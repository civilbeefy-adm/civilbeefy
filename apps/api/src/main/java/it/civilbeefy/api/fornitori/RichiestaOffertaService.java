package it.civilbeefy.api.fornitori;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.notifiche.NotificaService;
import it.civilbeefy.api.notifiche.NuovaNotifica;
import it.civilbeefy.api.notifiche.Pubblico;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Richieste di offerta (voce 1.18b, docs/moduli/fornitori.md, decisioni 1–3). Chi ha {@code fornitori-offerte:edit}
 * (il capocantiere) le crea per i cantieri del suo ambito, le corregge finché sono inviate, le annulla, le riapre e
 * segna l'arrivo in cantiere. Chi ha {@code quote-requests:manage} (l'ufficio approvvigionamenti) le prende in carico,
 * sceglie le aziende, registra le offerte, ordina o respinge. Ogni passaggio di stato è controllato qui: uno arrivato
 * dalla coda offline quando non è più ammesso (la richiesta è stata nel frattempo annullata, respinta o ordinata)
 * risponde 422 e l'autore lo vede nella coda («vale il primo arrivato»). Gli importi li vede chi chiede o lavora le
 * richieste (decisione 3).
 */
@Service
public class RichiestaOffertaService {

    static final String VIEW = "fornitori-offerte:view";
    static final String CHIEDE = "fornitori-offerte:edit";
    static final String GESTISCE = "quote-requests:manage";
    private static final String TIPO_CANTIERE = "cantiere";
    private static final String LINK = "/fornitori/offerte";
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    private static final DateTimeFormatter GIORNO = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    static final Map<String, String> STATI = Map.of(
            RichiestaOfferta.INVIATA, "Inviata", RichiestaOfferta.PRESA, "Presa in carico",
            RichiestaOfferta.CHIESTE, "Offerte chieste", RichiestaOfferta.RICEVUTE, "Offerte ricevute",
            RichiestaOfferta.ORDINATA, "Ordinato", RichiestaOfferta.ARRIVATA, "Arrivato in cantiere",
            RichiestaOfferta.RESPINTA, "Respinta", RichiestaOfferta.ANNULLATA, "Annullata");

    private final RichiestaOffertaRepository repository;
    private final EventoRichiestaRepository eventi;
    private final FornitoreRepository fornitori;
    private final AmbitiDati ambiti;
    private final NotificaService notifiche;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public RichiestaOffertaService(RichiestaOffertaRepository repository, EventoRichiestaRepository eventi,
                                   FornitoreRepository fornitori, AmbitiDati ambiti, NotificaService notifiche,
                                   JdbcTemplate jdbc, Clock clock) {
        this.repository = repository;
        this.eventi = eventi;
        this.fornitori = fornitori;
        this.ambiti = ambiti;
        this.notifiche = notifiche;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    static boolean vedeImporti(Set<String> autorita) {
        return autorita.contains(CHIEDE) || autorita.contains(GESTISCE);
    }

    @Transactional(readOnly = true)
    public List<RichiestaOffertaDto> elenco(String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambito(tenantId, utente);
        boolean importi = vedeImporti(autorita);
        return repository.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(tenantId).stream()
                .filter(r -> ambito.consente(r.getSiteId()))
                .map(r -> RichiestaOffertaDto.from(r, importi)).toList();
    }

    /** Messaggi e passaggi di stato delle richieste che l'utente vede. */
    @Transactional(readOnly = true)
    public List<EventoRichiestaDto> storia(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambito(tenantId, utente);
        Set<UUID> visibili = new HashSet<>();
        for (RichiestaOfferta r : repository.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(tenantId)) {
            if (ambito.consente(r.getSiteId())) {
                visibili.add(r.getId());
            }
        }
        return eventi.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtAsc(tenantId).stream()
                .filter(e -> visibili.contains(e.getRequestId())).map(EventoRichiestaDto::from).toList();
    }

    /**
     * Upsert idempotente: creazione (solo chi chiede), correzione, lavoro dell'ufficio e passaggi di stato. Lo stesso
     * corpo reinviato dalla coda offline non cambia niente.
     */
    @Transactional
    public RichiestaOffertaDto upsert(UUID id, RichiestaOffertaDto.Input in, String utente, String nome,
                                      Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Instant at = clock.instant();
        boolean gestore = autorita.contains(GESTISCE);
        boolean chiede = autorita.contains(CHIEDE);
        Optional<RichiestaOfferta> esistente = repository.findByIdAndTenantId(id, tenantId);
        if (esistente.isPresent() && esistente.get().isDeleted()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Richiesta non trovata");
        }
        controllaRighe(tenantId, in);

        if (esistente.isEmpty()) {
            if (!chiede) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Le richieste di offerta le crea il capocantiere");
            }
            if (!esisteCantiere(tenantId, in.siteId()) || !ambito(tenantId, utente).consente(in.siteId())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
            }
            controllaCodice(tenantId, id, in.code());
            RichiestaOfferta r = new RichiestaOfferta(id, tenantId, in.siteId(), in.code(), utente, nome, at);
            r.descrivi(in, utente, at);
            RichiestaOfferta salvata = repository.saveAndFlush(r);
            registraPassaggio(tenantId, salvata, utente, nome, at);
            avvisaUfficio(tenantId, salvata, "Nuova richiesta di offerta " + salvata.getCode(),
                    salvata.getDescription() + nomeCantiere(tenantId, salvata.getSiteId(), " · cantiere ")
                            + (salvata.getNeededBy() == null ? "" : " · serve entro "
                            + GIORNO.format(salvata.getNeededBy())), utente);
            return RichiestaOffertaDto.from(salvata, vedeImporti(autorita));
        }

        RichiestaOfferta r = esistente.get();
        if (!ambito(tenantId, utente).consente(r.getSiteId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Richiesta non trovata");
        }
        if (!r.getSiteId().equals(in.siteId()) || !r.getCode().equals(in.code())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Non si cambiano il cantiere né il codice della richiesta");
        }
        String da = r.getStatus();
        String a = in.status() == null ? da : in.status();
        if (!da.equals(a) && !ammesso(da, a, r.getPreviousStatus(), gestore, chiede)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Passaggio non ammesso: la richiesta è ora «" + STATI.get(da) + "»");
        }

        if (gestore && !RichiestaOfferta.ANNULLATA.equals(da)) {
            r.descrivi(in, utente, at);
            r.lavora(in.suppliers() == null ? List.of() : in.suppliers(),
                    offerteControllate(in), utente, at);
        } else if (chiede && RichiestaOfferta.INVIATA.equals(da)
                && (RichiestaOfferta.INVIATA.equals(a) || RichiestaOfferta.ANNULLATA.equals(a))) {
            r.descrivi(in, utente, at);
        } else if (da.equals(a)) {
            // Nessun cambiamento ammesso per chi scrive (es. il capocantiere su una richiesta già presa in carico).
            if (!gestore && !chiede) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Richiesta in sola lettura");
            }
            return RichiestaOffertaDto.from(r, vedeImporti(autorita));
        }

        LocalDate oggi = LocalDate.now(clock.withZone(FUSO));
        if (!da.equals(a)) {
            r.passaA(a, utente, at);
            switch (a) {
                case RichiestaOfferta.RESPINTA -> {
                    if (in.rejectionReason() == null || in.rejectionReason().isBlank()) {
                        throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                                "Scrivi il motivo per cui la richiesta è respinta");
                    }
                    r.respingi(in.rejectionReason());
                }
                case RichiestaOfferta.ORDINATA -> {
                    if (!RichiestaOfferta.ARRIVATA.equals(da)) {
                        RichiestaOffertaDto.Offerta scelta = r.getOffers().stream()
                                .filter(o -> o.id().equals(in.chosenOfferId())).findFirst()
                                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                                        "Scegli l'offerta da ordinare"));
                        UUID fornitoreId = fornitori.findFirstByTenantIdAndNameKeyAndDeletedAtIsNull(tenantId,
                                NomiAziende.chiave(scelta.supplierName())).map(Fornitore::getId).orElse(null);
                        r.ordina(scelta, fornitoreId, oggi, in.expectedDelivery());
                    }
                }
                case RichiestaOfferta.ARRIVATA -> r.arriva(in.arrivedOn() == null ? oggi : in.arrivedOn());
                default -> {
                }
            }
        } else if (gestore && RichiestaOfferta.ORDINATA.equals(da) && in.expectedDelivery() != null) {
            r.consegna(in.expectedDelivery());
        }
        RichiestaOfferta salvata = repository.saveAndFlush(r);
        if (!da.equals(a)) {
            registraPassaggio(tenantId, salvata, utente, nome, at);
            avvisaPassaggio(tenantId, salvata, utente);
        }
        return RichiestaOffertaDto.from(salvata, vedeImporti(autorita));
    }

    /**
     * Chi può passare da uno stato all'altro. Il richiedente annulla finché la richiesta è inviata, la riapre e segna
     * l'arrivo; l'ufficio la lavora nei passi prima dell'ordine (anche indietro), ordina, respinge, la riapre e
     * corregge un ordine o un arrivo segnato per sbaglio.
     */
    static boolean ammesso(String da, String a, String precedente, boolean gestore, boolean chiede) {
        if (RichiestaOfferta.USCITE.contains(da)) {
            boolean chi = RichiestaOfferta.RESPINTA.equals(da) ? gestore : gestore || chiede;
            return chi && a.equals(precedente);
        }
        boolean primaDellOrdine = RichiestaOfferta.PRIMA_DELL_ORDINE.contains(da);
        return switch (a) {
            case RichiestaOfferta.ANNULLATA -> chiede && RichiestaOfferta.INVIATA.equals(da);
            case RichiestaOfferta.RESPINTA -> gestore && primaDellOrdine;
            case RichiestaOfferta.ARRIVATA -> (gestore || chiede) && RichiestaOfferta.ORDINATA.equals(da);
            case RichiestaOfferta.ORDINATA -> gestore && (primaDellOrdine || RichiestaOfferta.ARRIVATA.equals(da));
            case RichiestaOfferta.INVIATA, RichiestaOfferta.PRESA, RichiestaOfferta.CHIESTE,
                 RichiestaOfferta.RICEVUTE -> gestore && (primaDellOrdine || RichiestaOfferta.ORDINATA.equals(da));
            default -> false;
        };
    }

    /** Cancellazione logica, idempotente: solo l'ufficio (il richiedente annulla). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambito(tenantId, utente);
        repository.findByIdAndTenantId(id, tenantId).filter(r -> !r.isDeleted() && ambito.consente(r.getSiteId()))
                .ifPresent(r -> r.markDeleted(utente, clock.instant()));
        repository.flush();
    }

    /**
     * Un messaggio nuovo, idempotente (lo stesso id reinviato dalla coda non ne crea un secondo). Lo scrive chi vede la
     * richiesta; avvisa il richiedente se scrive l'ufficio, l'ufficio se scrive il cantiere.
     */
    @Transactional
    public EventoRichiestaDto messaggio(UUID id, EventoRichiestaDto.Input in, String utente, String nome,
                                        Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Optional<EventoRichiesta> esistente = eventi.findByIdAndTenantId(id, tenantId);
        if (esistente.isPresent()) {
            EventoRichiesta e = esistente.get();
            if (e.isDeleted() || !e.getAuthor().equals(utente) || !e.getRequestId().equals(in.requestId())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Messaggio già registrato");
            }
            return EventoRichiestaDto.from(e);
        }
        RichiestaOfferta r = repository.findByIdAndTenantId(in.requestId(), tenantId)
                .filter(x -> !x.isDeleted() && ambito(tenantId, utente).consente(x.getSiteId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Richiesta non trovata"));
        EventoRichiesta e = eventi.saveAndFlush(new EventoRichiesta(id, tenantId, r.getId(),
                EventoRichiesta.MESSAGGIO, in.text().strip(), null, utente, nome, clock.instant()));
        String titolo = "Messaggio su " + r.getCode() + (nome == null || nome.isBlank() ? "" : " da " + nome);
        if (autorita.contains(GESTISCE)) {
            avvisa(tenantId, Set.of(r.getRequestedBy()), titolo, e.getText(), utente);
        } else {
            avvisaUfficio(tenantId, r, titolo, e.getText(), utente);
        }
        return EventoRichiestaDto.from(e);
    }

    /** Controllo di riga dei documenti: chi vede la richiesta (cantiere del suo ambito). */
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<RichiestaOfferta> r = repository.findByIdAndTenantId(id, tenantId);
        if (r.isEmpty()) {
            // Il documento può arrivare prima della richiesta (coda offline): lo si accetta da chi può crearla.
            return scrittura && autorita.contains(CHIEDE);
        }
        if (r.get().isDeleted()) {
            return false;
        }
        if (scrittura && !autorita.contains(CHIEDE) && !autorita.contains(GESTISCE)) {
            return false;
        }
        return ambito(tenantId, utente).consente(r.get().getSiteId());
    }

    private void controllaRighe(UUID tenantId, RichiestaOffertaDto.Input in) {
        Set<UUID> idRighe = new HashSet<>();
        Set<UUID> materiali = new LinkedHashSet<>();
        for (RichiestaOffertaDto.Riga riga : in.lines()) {
            if (!idRighe.add(riga.id())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Righe ripetute");
            }
            if (riga.materialId() != null) {
                materiali.add(riga.materialId());
            }
        }
        if (!materiali.isEmpty()) {
            Integer trovati = jdbc.queryForObject("SELECT count(*) FROM materials WHERE tenant_id = ? "
                    + "AND id = ANY (?) AND deleted_at IS NULL", Integer.class, tenantId,
                    materiali.toArray(new UUID[0]));
            if (trovati == null || trovati != materiali.size()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Materiale non trovato nell'Elenco materiali");
            }
        }
    }

    /** Prezzi riferiti a righe della richiesta; il totale si calcola dai prezzi quando ogni riga ne ha uno. */
    private static List<RichiestaOffertaDto.Offerta> offerteControllate(RichiestaOffertaDto.Input in) {
        if (in.offers() == null) {
            return List.of();
        }
        Map<UUID, BigDecimal> quantita = new HashMap<>();
        for (RichiestaOffertaDto.Riga riga : in.lines()) {
            quantita.put(riga.id(), riga.quantity());
        }
        Set<UUID> idOfferte = new HashSet<>();
        return in.offers().stream().map(o -> {
            if (!idOfferte.add(o.id())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Offerte ripetute");
            }
            List<RichiestaOffertaDto.PrezzoRiga> prezzi = o.lines() == null ? List.of() : o.lines();
            BigDecimal totale = BigDecimal.ZERO;
            boolean completo = !prezzi.isEmpty();
            for (RichiestaOffertaDto.PrezzoRiga p : prezzi) {
                if (!quantita.containsKey(p.lineId())) {
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                            "Il prezzo si riferisce a una riga che la richiesta non ha");
                }
                BigDecimal q = quantita.get(p.lineId());
                if (p.unitPrice() == null || q == null) {
                    completo = false;
                } else {
                    totale = totale.add(p.unitPrice().multiply(q));
                }
            }
            BigDecimal importo = completo ? totale.setScale(2, RoundingMode.HALF_UP) : o.amount();
            return new RichiestaOffertaDto.Offerta(o.id(), o.supplierName().strip(), importo, o.deliveryDate(),
                    o.notes() == null || o.notes().isBlank() ? null : o.notes().strip(), List.copyOf(prezzi));
        }).toList();
    }

    private void controllaCodice(UUID tenantId, UUID id, String codice) {
        if (repository.existsByTenantIdAndCodeAndIdNot(tenantId, codice, id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Codice della richiesta già usato");
        }
    }

    private void registraPassaggio(UUID tenantId, RichiestaOfferta r, String utente, String nome, Instant at) {
        String testo = switch (r.getStatus()) {
            case RichiestaOfferta.RESPINTA -> r.getRejectionReason();
            case RichiestaOfferta.ORDINATA -> r.getChosenSupplier() == null ? null : "Ordinato a "
                    + r.getChosenSupplier() + (r.getExpectedDelivery() == null ? ""
                    : ", consegna prevista il " + GIORNO.format(r.getExpectedDelivery()));
            default -> null;
        };
        eventi.saveAndFlush(new EventoRichiesta(UUID.randomUUID(), tenantId, r.getId(), EventoRichiesta.STATO, testo,
                r.getStatus(), utente, nome, at));
    }

    /** Al richiedente a ogni passaggio fatto da altri; all'ordine anche al responsabile del cantiere. */
    private void avvisaPassaggio(UUID tenantId, RichiestaOfferta r, String autore) {
        Set<String> destinatari = new LinkedHashSet<>();
        destinatari.add(r.getRequestedBy());
        String corpo = r.getDescription();
        if (RichiestaOfferta.ORDINATA.equals(r.getStatus())) {
            String responsabile = jdbc.query("SELECT manager_id FROM sites WHERE id = ? AND tenant_id = ?",
                    rs -> rs.next() ? rs.getString(1) : null, r.getSiteId(), tenantId);
            if (responsabile != null) {
                destinatari.add(responsabile);
            }
            if (r.getChosenSupplier() != null) {
                corpo += "\nFornitore: " + r.getChosenSupplier() + (r.getExpectedDelivery() == null ? ""
                        : "\nConsegna prevista: " + GIORNO.format(r.getExpectedDelivery()));
            }
        } else if (RichiestaOfferta.RESPINTA.equals(r.getStatus())) {
            corpo += "\nMotivo: " + r.getRejectionReason();
        }
        avvisa(tenantId, destinatari, "Richiesta " + r.getCode() + ": " + STATI.get(r.getStatus()), corpo, autore);
    }

    /** L'ufficio approvvigionamenti: chi ha quote-requests:manage in uno dei suoi ruoli. */
    private void avvisaUfficio(UUID tenantId, RichiestaOfferta r, String titolo, String corpo, String autore) {
        Set<String> ufficio = new LinkedHashSet<>(jdbc.queryForList("""
                SELECT DISTINCT ur.user_id FROM user_roles ur
                JOIN tenant_role_permissions p ON p.tenant_id = ur.tenant_id AND p.role_id = ur.role_id
                WHERE ur.tenant_id = ? AND p.permission_code = ?
                """, String.class, tenantId, GESTISCE));
        avvisa(tenantId, ufficio, titolo, corpo, autore);
    }

    /** Solo persone della rubrica, mai l'autore. */
    private void avvisa(UUID tenantId, Set<String> destinatari, String titolo, String corpo, String autore) {
        for (String d : destinatari) {
            if (d == null || d.equals(autore)) {
                continue;
            }
            Integer noto = jdbc.queryForObject("SELECT count(*) FROM app_users WHERE tenant_id = ? AND user_id = ?",
                    Integer.class, tenantId, d);
            if (noto != null && noto > 0) {
                notifiche.send(NuovaNotifica.system("quote-request", titolo, corpo, LINK, Pubblico.user(d), false,
                        false));
            }
        }
    }

    private String nomeCantiere(UUID tenantId, UUID siteId, String prefisso) {
        String nome = jdbc.query("SELECT name FROM sites WHERE id = ? AND tenant_id = ?",
                rs -> rs.next() ? rs.getString(1) : null, siteId, tenantId);
        return nome == null ? "" : prefisso + nome;
    }

    private boolean esisteCantiere(UUID tenantId, UUID siteId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM sites WHERE id = ? AND tenant_id = ? "
                + "AND deleted_at IS NULL", Integer.class, siteId, tenantId);
        return n != null && n > 0;
    }

    private AmbitoRisorse ambito(UUID tenantId, String utente) {
        return ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
    }
}
