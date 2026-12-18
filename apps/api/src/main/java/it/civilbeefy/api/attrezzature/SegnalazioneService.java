package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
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
 * Segnalazioni su attrezzature e mezzi (voce 1.16b). Chi ha {@code attrezzature-segnalazioni:view} (anche operaio e
 * caposquadra) apre le sue e le vede; chi ha {@code attrezzature-segnalazioni:edit} (capocantiere, manager) vede quelle
 * dei cantieri del suo ambito, le prende in carico e le chiude con l'esito. Un guasto aperto rende il mezzo «guasto»;
 * la chiusura ne scrive lo stato. All'apertura avvisa il responsabile e i capocantiere del cantiere; alla chiusura chi
 * l'ha aperta.
 */
@Service
public class SegnalazioneService {

    static final String VIEW = "attrezzature-segnalazioni:view";
    static final String EDIT = "attrezzature-segnalazioni:edit";
    private static final String LINK = "/attrezzature/segnalazioni";
    private static final java.util.Map<String, String> TIPI = java.util.Map.of(
            "fault", "Guasto", "maintenance", "Manutenzione", "request", "Intervento richiesto");

    private final SegnalazioneRepository repository;
    private final AttrezzaturaRepository attrezzature;
    private final AmbitiDati ambiti;
    private final NotificaService notifiche;
    private final JdbcTemplate jdbc;
    private final ResponsabiliCantiere responsabili;
    private final Clock clock;

    public SegnalazioneService(SegnalazioneRepository repository, AttrezzaturaRepository attrezzature,
                               AmbitiDati ambiti, NotificaService notifiche, JdbcTemplate jdbc,
                               ResponsabiliCantiere responsabili, Clock clock) {
        this.repository = repository;
        this.attrezzature = attrezzature;
        this.ambiti = ambiti;
        this.notifiche = notifiche;
        this.jdbc = jdbc;
        this.responsabili = responsabili;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<SegnalazioneDto> elenco(String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean costi = AttrezzaturaService.vedeCosti(autorita);
        if (!autorita.contains(EDIT)) {
            return repository.findByTenantIdAndReportedByAndDeletedAtIsNullOrderByCreatedAtDesc(tenantId, utente)
                    .stream().map(s -> SegnalazioneDto.from(s, costi)).toList();
        }
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE);
        return repository.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(tenantId).stream()
                .filter(s -> s.getSiteId() == null || ambito.consente(s.getSiteId()))
                .map(s -> SegnalazioneDto.from(s, costi)).toList();
    }

    /**
     * Segnalazioni nuove (non ancora prese in carico) sui cantieri del proprio ambito (voce 1.16g, numero rosso sulla voce
     * «Segnalazioni»); quelle senza cantiere contano per tutti, come nell'elenco.
     */
    @Transactional(readOnly = true)
    public long aperte(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE);
        return repository.aperte(tenantId).stream()
                .filter(c -> c.getSiteId() == null || ambito.consente(c.getSiteId()))
                .mapToLong(OraMacchinaRepository.PerCantiere::getRighe).sum();
    }

    /** Upsert idempotente: apertura, correzione della descrizione, presa in carico, chiusura, riapertura. */
    @Transactional
    public SegnalazioneDto upsert(UUID id, SegnalazioneDto.Input input, String utente, String nome,
                                  Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean gestore = autorita.contains(EDIT);
        boolean costi = AttrezzaturaService.vedeCosti(autorita);
        Instant at = clock.instant();
        Optional<Segnalazione> esistente = repository.findByIdAndTenantId(id, tenantId).filter(s -> !s.isDeleted());
        String stato = input.status() == null ? Segnalazione.APERTA : input.status();

        if (esistente.isEmpty()) {
            Attrezzatura mezzo = attrezzature.findByIdAndTenantId(input.equipmentId(), tenantId)
                    .filter(a -> !a.isDeleted())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                            "Attrezzatura non trovata"));
            if (input.siteId() != null && (!attrezzature.esisteCantiere(tenantId, input.siteId())
                    || !ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE)
                            .consente(input.siteId()))) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
            }
            Segnalazione s = new Segnalazione(id, tenantId, mezzo.getId(), input.siteId(), utente, nome, at);
            s.descrivi(input.kind(), input.description(), utente, at);
            if (gestore && !Segnalazione.APERTA.equals(stato)) {
                s.gestisci(stato, input.outcome(), input.cost(), costi, input.conditionAfter(), utente, at);
            }
            Segnalazione salvata = repository.saveAndFlush(s);
            aggiornaMezzo(tenantId, salvata, mezzo, utente, at);
            avvisaApertura(tenantId, salvata, mezzo, utente, nome);
            return SegnalazioneDto.from(salvata, costi);
        }

        Segnalazione s = esistente.get();
        if (!s.getEquipmentId().equals(input.equipmentId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Non si cambia l'attrezzatura");
        }
        boolean autore = utente.equals(s.getReportedBy());
        if (!gestore) {
            if (!autore) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Segnalazione non trovata");
            }
            if (!Segnalazione.APERTA.equals(s.getStatus()) || !Segnalazione.APERTA.equals(stato)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "La segnalazione è già presa in carico: non si modifica più");
            }
            s.descrivi(input.kind(), input.description(), utente, at);
        } else {
            if (s.getSiteId() != null && !ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE)
                    .consente(s.getSiteId())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Segnalazione non trovata");
            }
            boolean eraAperta = s.isAperta();
            s.descrivi(input.kind(), input.description(), utente, at);
            s.gestisci(stato, input.outcome(), input.cost(), costi, input.conditionAfter(), utente, at);
            if (eraAperta && !s.isAperta() && !autore) {
                avvisaChiusura(tenantId, s);
            }
        }
        Segnalazione salvata = repository.saveAndFlush(s);
        attrezzature.findByIdAndTenantId(s.getEquipmentId(), tenantId).filter(a -> !a.isDeleted())
                .ifPresent(mezzo -> aggiornaMezzo(tenantId, salvata, mezzo, utente, at));
        return SegnalazioneDto.from(salvata, costi);
    }

    /** Cancellazione logica, idempotente (solo chi gestisce le segnalazioni). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(s -> !s.isDeleted()).ifPresent(s -> {
            Instant at = clock.instant();
            s.markDeleted(utente, at);
            if (Segnalazione.GUASTO.equals(s.getKind()) && s.isAperta()
                    && !repository.altriGuastiAperti(tenantId, s.getEquipmentId(), s.getId())) {
                attrezzature.findByIdAndTenantId(s.getEquipmentId(), tenantId)
                        .filter(a -> Attrezzatura.GUASTA.equals(a.getCondition()))
                        .ifPresent(a -> a.cambiaStato(Attrezzatura.IN_ORDINE, utente, at));
            }
        });
        repository.flush();
    }

    /**
     * Una fattura di manutenzione chiude la segnalazione aperta del mezzo (voce 1.16e, decisione 12): esito = cosa è
     * stato fatto, costo = imponibile della riga, mezzo di nuovo in ordine se non restano altri guasti. Una segnalazione
     * già chiusa (reinvio della stessa fattura dalla outbox) resta com'è; una di un altro mezzo o cancellata risponde 422.
     */
    void chiudiDaFattura(UUID tenantId, UUID id, Attrezzatura mezzo, String esito, java.math.BigDecimal costo,
                         String utente, Instant at) {
        Segnalazione s = repository.findByIdAndTenantId(id, tenantId)
                .filter(x -> !x.isDeleted() && x.getEquipmentId().equals(mezzo.getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Segnalazione non trovata per questo mezzo"));
        if (!s.isAperta()) {
            return;
        }
        s.gestisci(Segnalazione.CHIUSA, esito, costo, true, Attrezzatura.IN_ORDINE, utente, at);
        Segnalazione salvata = repository.saveAndFlush(s);
        aggiornaMezzo(tenantId, salvata, mezzo, utente, at);
        if (!utente.equals(s.getReportedBy())) {
            avvisaChiusura(tenantId, salvata);
        }
    }

    /** Controllo di riga delle foto: chi l'ha aperta, o chi gestisce le segnalazioni del cantiere. */
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<Segnalazione> s = repository.findByIdAndTenantId(id, tenantId);
        if (s.isEmpty()) {
            // La foto può arrivare prima della segnalazione (coda offline): la si accetta, la riga verrà verificata.
            return scrittura && (autorita.contains(VIEW) || autorita.contains(EDIT));
        }
        if (s.get().isDeleted()) {
            return false;
        }
        if (utente.equals(s.get().getReportedBy())) {
            return true;
        }
        return autorita.contains(EDIT) && (s.get().getSiteId() == null || ambiti.risorseVisibili(tenantId, utente,
                AttrezzaturaService.TIPO_CANTIERE).consente(s.get().getSiteId()));
    }

    /** Guasto aperto → mezzo guasto; chiusura → lo stato scritto nell'esito (se non restano altri guasti aperti). */
    private void aggiornaMezzo(UUID tenantId, Segnalazione s, Attrezzatura mezzo, String utente, Instant at) {
        if (s.isAperta()) {
            if (Segnalazione.GUASTO.equals(s.getKind())) {
                mezzo.cambiaStato(Attrezzatura.GUASTA, utente, at);
            }
        } else if (s.getConditionAfter() != null
                && (!Attrezzatura.IN_ORDINE.equals(s.getConditionAfter())
                    || !repository.altriGuastiAperti(tenantId, mezzo.getId(), s.getId()))) {
            mezzo.cambiaStato(s.getConditionAfter(), utente, at);
        }
    }

    private void avvisaApertura(UUID tenantId, Segnalazione s, Attrezzatura mezzo, String autore, String nome) {
        Set<String> destinatari = s.getSiteId() == null ? new LinkedHashSet<>()
                : responsabili.di(tenantId, s.getSiteId(), "capocantiere", "manager");
        if (destinatari.isEmpty()) {
            // Nessuno legato al cantiere: avvisa i Manager dell'azienda, così la segnalazione non resta senza lettori.
            destinatari.addAll(jdbc.queryForList("""
                    SELECT DISTINCT ur.user_id FROM user_roles ur JOIN tenant_roles r ON r.id = ur.role_id
                    JOIN app_users u ON u.tenant_id = ur.tenant_id AND u.user_id = ur.user_id
                    WHERE ur.tenant_id = ? AND r.code = 'manager'
                    """, String.class, tenantId));
        }
        destinatari.remove(autore);
        String titolo = TIPI.getOrDefault(s.getKind(), "Segnalazione") + ": " + mezzo.getName()
                + (mezzo.getSerial() == null ? "" : " (" + mezzo.getSerial() + ")");
        String corpo = s.getDescription() + (nome == null || nome.isBlank() ? "" : "\n\nSegnalato da " + nome);
        for (String d : destinatari) {
            notifiche.send(NuovaNotifica.system("equipment.report", titolo, corpo, LINK, Pubblico.user(d), false,
                    false));
        }
    }

    private void avvisaChiusura(UUID tenantId, Segnalazione s) {
        Integer noto = jdbc.queryForObject("SELECT count(*) FROM app_users WHERE tenant_id = ? AND user_id = ?",
                Integer.class, tenantId, s.getReportedBy());
        if (noto == null || noto == 0) {
            return;
        }
        String nomeMezzo = attrezzature.findByIdAndTenantId(s.getEquipmentId(), tenantId)
                .map(Attrezzatura::getName).orElse("attrezzatura");
        notifiche.send(NuovaNotifica.system("equipment.report.closed", "Segnalazione chiusa: " + nomeMezzo,
                s.getOutcome() == null ? "" : s.getOutcome(), LINK, Pubblico.user(s.getReportedBy()), false, false));
    }
}
