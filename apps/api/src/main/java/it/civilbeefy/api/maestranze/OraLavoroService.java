package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ore del giorno (voci 1.12b-c, 1.12e). Chi può scrivere cosa:
 * <ul>
 *   <li>operaio ({@code maestranze-ore:edit}): solo le righe della persona collegata al suo utente, sul cantiere su
 *       cui è impegnata (ore, lavorazione e cassa integrazione proposta con il motivo), e solo finché il capocantiere non le ha confermate;</li>
 *   <li>caposquadra ({@code maestranze-squadra:edit}): come l'operaio, per sé e per la sua squadra;</li>
 *   <li>capocantiere ({@code maestranze-personale:edit} per la ditta, {@code maestranze-subappalto:edit} per
 *       subappalto e cottimo): correzione, cassa integrazione e conferma, sui cantieri del suo ambito.</li>
 * </ul>
 * Ogni operazione è filtrata per tenant (anche se la RLS già protegge).
 */
@Service
public class OraLavoroService {

    static final String ORE_VIEW = "maestranze-ore:view";
    static final String ORE_EDIT = "maestranze-ore:edit";
    static final String SQUADRA_VIEW = "maestranze-squadra:view";
    static final String SQUADRA_EDIT = "maestranze-squadra:edit";
    static final String PERSONALE_VIEW = "maestranze-personale:view";
    static final String PERSONALE_EDIT = "maestranze-personale:edit";
    static final String SUBAPPALTO_VIEW = "maestranze-subappalto:view";
    static final String SUBAPPALTO_EDIT = "maestranze-subappalto:edit";

    /** Tipo di risorsa dei cantieri per l'ambito dei dati (lo governa il modulo cantieri). */
    private static final String TIPO_CANTIERE = "cantiere";
    /** Periodo massimo di una lettura: due mesi abbondanti (la settimana o il mese del capocantiere). */
    private static final int GIORNI_MASSIMI = 62;
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    private final OraLavoroRepository repository;
    private final PersonaRepository persone;
    private final AmbitiDati ambiti;
    private final Clock clock;
    private final AppartenenzeSquadra squadre;

    public OraLavoroService(OraLavoroRepository repository, PersonaRepository persone, AmbitiDati ambiti,
                            Clock clock, AppartenenzeSquadra squadre) {
        this.repository = repository;
        this.persone = persone;
        this.ambiti = ambiti;
        this.clock = clock;
        this.squadre = squadre;
    }

    /**
     * Le ore dell'operaio in «Gestione squadre» (voce 1.12r): le righe della persona collegata all'utente (nessuna se
     * l'utente non è nell'elenco) e, tra le persone, i compagni della sua squadra di oggi, senza le loro ore.
     */
    @Transactional(readOnly = true)
    public OraLavoroDto.Vista mie(LocalDate from, LocalDate to, String utente) {
        UUID tenantId = ContestoTenant.require();
        LocalDate[] periodo = periodo(from, to);
        Optional<Persona> me = personaDi(tenantId, utente);
        if (me.isEmpty()) {
            return new OraLavoroDto.Vista(null, List.of(), List.of(), List.of());
        }
        return vista(tenantId, me.get(), squadraDi(tenantId, me.get()), righeDi(tenantId, List.of(me.get()), periodo),
                false);
    }

    /** Le ore del caposquadra in «Gestione squadre»: lui e le persone attive che oggi sono nella sua squadra. */
    @Transactional(readOnly = true)
    public OraLavoroDto.Vista squadra(LocalDate from, LocalDate to, String utente) {
        UUID tenantId = ContestoTenant.require();
        LocalDate[] periodo = periodo(from, to);
        Optional<Persona> capo = personaDi(tenantId, utente).filter(Persona::isTeamLeader);
        if (capo.isEmpty()) {
            return new OraLavoroDto.Vista(null, List.of(), List.of(), List.of());
        }
        // Solo chi oggi guida davvero la squadra la vede intera; un membro con il permesso vede solo se stesso.
        var sua = squadre.di(tenantId, capo.get().getId(), squadre.oggi());
        List<Persona> squadra = sua.filter(s -> capo.get().getId().equals(s.leaderId())).isPresent()
                ? squadraDi(tenantId, capo.get()) : List.of(capo.get());
        return vista(tenantId, capo.get(), squadra, righeDi(tenantId, squadra, periodo), false);
    }

    /**
     * Tabella del cantiere per il capocantiere: le righe del periodo e le persone dei tipi che può vedere (la ditta
     * con {@code maestranze-personale}, subappalto e cottimo con {@code maestranze-subappalto}), senza costi.
     */
    @Transactional(readOnly = true)
    public OraLavoroDto.Vista cantiere(UUID siteId, LocalDate from, LocalDate to, String utente,
                                       Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        LocalDate[] periodo = periodo(from, to);
        verificaCantiere(tenantId, siteId, utente);
        Set<String> tipi = tipiVisibili(autorita, false);
        if (tipi.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Permesso mancante");
        }
        List<Persona> elenco = persone.findByTenantIdAndKindInAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(tenantId, tipi);
        Set<UUID> ammesse = new HashSet<>(elenco.stream().map(Persona::getId).toList());
        List<OraLavoro> righe = repository
                .findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(tenantId, siteId,
                        periodo[0], periodo[1])
                .stream().filter(r -> ammesse.contains(r.getWorkerId())).toList();
        return vista(tenantId, personaDi(tenantId, utente).orElse(null), elenco, righe, true);
    }

    /**
     * Costo delle ore di un cantiere nel periodo (voce 1.12h, riepilogo della settimana): tutte le persone con ore,
     * di ogni tipo, con ore × costo orario e il contatore dei fogli. Solo per chi vede l'elenco personale (lo
     * controlla il controller) e sui cantieri del suo ambito.
     */
    @Transactional(readOnly = true)
    public CostoOreDto costi(UUID siteId, LocalDate from, LocalDate to, String utente) {
        UUID tenantId = ContestoTenant.require();
        LocalDate[] periodo = periodo(from, to);
        verificaCantiere(tenantId, siteId, utente);
        var perPersona = new LinkedHashMap<UUID, List<OraLavoro>>();
        repository.findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(tenantId, siteId,
                periodo[0], periodo[1]).forEach(r -> perPersona
                .computeIfAbsent(r.getWorkerId(), k -> new ArrayList<>()).add(r));
        List<Persona> chi = persone.findAllById(perPersona.keySet()).stream()
                .filter(p -> p.getTenantId().equals(tenantId) && !p.isDeleted())
                .sorted(Comparator.comparing(Persona::getLastName, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Persona::getFirstName, String.CASE_INSENSITIVE_ORDER))
                .toList();
        BigDecimal ore = BigDecimal.ZERO;
        BigDecimal cig = BigDecimal.ZERO;
        BigDecimal costo = BigDecimal.ZERO;
        int uguali = 0;
        int diverse = 0;
        int senzaFoglio = 0;
        int senzaCosto = 0;
        List<CostoOreDto.PersonaCosto> elenco = new ArrayList<>();
        for (Persona p : chi) {
            List<CostoOreDto.Giorno> giorni = perPersona.get(p.getId()).stream()
                    .map(r -> CostoOreDto.giorno(r, p.getHourlyCost())).toList();
            BigDecimal suaOre = somma(giorni.stream().map(CostoOreDto.Giorno::hours).toList());
            BigDecimal suaCig = somma(giorni.stream().map(CostoOreDto.Giorno::cigHours).toList());
            BigDecimal suoCosto = CostoOreDto.costo(suaOre, p.getHourlyCost());
            for (CostoOreDto.Giorno g : giorni) {
                switch (g.sheet()) {
                    case CostoOreDto.UGUALI -> uguali++;
                    case CostoOreDto.DIVERSE -> diverse++;
                    default -> senzaFoglio++;
                }
            }
            if (suoCosto == null && suaOre.signum() > 0) {
                senzaCosto++;
            } else if (suoCosto != null) {
                costo = costo.add(suoCosto);
            }
            ore = ore.add(suaOre);
            cig = cig.add(suaCig);
            elenco.add(new CostoOreDto.PersonaCosto(p.getId(), p.getKind(), p.getFirstName(), p.getLastName(),
                    p.getQualification(), p.getCompanyName(), p.getHourlyCost(), giorni, suaOre, suaCig, suoCosto));
        }
        return new CostoOreDto(periodo[0], periodo[1], siteId, elenco,
                new CostoOreDto.Totali(ore, cig, costo, uguali, diverse, senzaFoglio, senzaCosto));
    }

    private static BigDecimal somma(List<BigDecimal> valori) {
        return valori.stream().filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    /**
     * Quante righe di subappalto e cottimo aspettano la verifica del capocantiere sui cantieri del suo ambito (voce
     * 1.12f, pallino sulla voce di menu «Subappalto e cottimo»). Solo un numero: nessun dato delle persone.
     */
    @Transactional(readOnly = true)
    public OraLavoroController.ConteggioDaVerificare daVerificare(String utente) {
        UUID tenantId = ContestoTenant.require();
        var visibili = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        var cantieri = repository.daVerificare(tenantId).stream().filter(c -> visibili.consente(c.getSiteId()))
                .toList();
        long righe = cantieri.stream().mapToLong(OraLavoroRepository.DaVerificare::getRighe).sum();
        // Il cantiere con la riga più vecchia: la dashboard apre la pagina su quel cantiere e quel giorno (voce 4.8).
        var primo = cantieri.stream().min(Comparator.comparing(OraLavoroRepository.DaVerificare::getPrimoGiorno));
        return new OraLavoroController.ConteggioDaVerificare(righe,
                primo.map(c -> LocalDate.parse(c.getPrimoGiorno())).orElse(null),
                primo.map(OraLavoroRepository.DaVerificare::getSiteId).orElse(null));
    }

    /** Upsert idempotente (anche dalla outbox): scrive solo i campi del ruolo dichiarato in {@code input.role()}. */
    @Transactional
    public OraLavoroDto upsert(UUID id, OraLavoroDto.Input input, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Persona persona = persone.findByIdAndTenantId(input.workerId(), tenantId).filter(p -> !p.isDeleted())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Persona non trovata"));
        Optional<OraLavoro> esistente = repository.findByIdAndTenantId(id, tenantId)
                .or(() -> repository.findByTenantIdAndSiteIdAndWorkerIdAndWorkDateAndDeletedAtIsNull(tenantId,
                        input.siteId(), input.workerId(), input.workDate()));
        if (esistente.isPresent() && !stessaChiave(esistente.get(), input)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "La riga è di un'altra persona, cantiere o giorno");
        }
        var at = clock.instant();
        boolean capocantiere = "manager".equals(input.role());
        if (capocantiere) {
            if (!puoGestire(persona, autorita, true)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Permesso mancante");
            }
            verificaCantiere(tenantId, input.siteId(), utente);
        } else {
            if (!puoScrivereComeOperaio(tenantId, persona, utente, autorita, input.workDate())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Puoi segnare solo le tue ore o quelle della tua squadra");
            }
            if (esistente.isEmpty() && !input.siteId().equals(cantiereDi(tenantId, persona, input.workDate()))) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "La persona non è impegnata su questo cantiere");
            }
            if (input.workDate().isAfter(LocalDate.now(clock.withZone(FUSO)))) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Non si segnano ore nel futuro");
            }
            if (esistente.filter(OraLavoro::isConfirmed).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Ore già confermate dal capocantiere");
            }
        }
        OraLavoro riga = esistente.orElseGet(() -> new OraLavoro(id, tenantId, input.workerId(), input.siteId(),
                input.workDate(), utente, at));
        if (capocantiere) {
            riga.scriviCapocantiere(input.managerHours(), input.managerActivity(), input.cigHours(), input.cigReason(),
                    input.confirmed(), input.absenceReason(), utente, at);
        } else {
            riga.scriviOperaio(input.workerHours(), input.workerActivity(), input.workerCigHours(),
                    input.workerCigReason(), input.workerWeather(), input.send(), utente, at);
        }
        return OraLavoroDto.from(repository.saveAndFlush(riga));
    }

    /** Cancellazione logica, idempotente, solo per il capocantiere: 204 anche se non esiste (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Optional<OraLavoro> riga = repository.findByIdAndTenantId(id, tenantId).filter(r -> !r.isDeleted());
        if (riga.isEmpty()) {
            if (tipiVisibili(autorita, true).isEmpty()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Permesso mancante");
            }
            return;
        }
        Persona persona = persone.findByIdAndTenantId(riga.get().getWorkerId(), tenantId).orElseThrow();
        if (!puoGestire(persona, autorita, true)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Permesso mancante");
        }
        verificaCantiere(tenantId, riga.get().getSiteId(), utente);
        riga.get().markDeleted(utente, clock.instant());
        repository.flush();
    }

    /**
     * Controllo di riga per le foto delle attività (voce 1.12d, allegati con {@code entityType = work_hours}):
     * l'operaio vede le sue, il caposquadra quelle della squadra, il capocantiere quelle dei cantieri del suo ambito.
     */
    @Transactional(readOnly = true)
    public boolean puoAccedere(UUID rigaId, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<OraLavoro> riga = repository.findByIdAndTenantId(rigaId, tenantId).filter(r -> !r.isDeleted());
        Optional<Persona> persona = riga.flatMap(r -> persone.findByIdAndTenantId(r.getWorkerId(), tenantId));
        if (persona.isEmpty()) {
            return false;
        }
        Optional<Persona> me = personaDi(tenantId, utente);
        if (me.isPresent() && me.get().getId().equals(persona.get().getId())
                && autorita.contains(scrittura ? ORE_EDIT : ORE_VIEW)) {
            return true;
        }
        if (me.isPresent() && me.get().isTeamLeader()
                && squadre.guidaLaSquadraDi(tenantId, me.get().getId(), persona.get().getId(),
                        riga.get().getWorkDate())
                && autorita.contains(scrittura ? SQUADRA_EDIT : SQUADRA_VIEW)) {
            return true;
        }
        return puoGestire(persona.get(), autorita, scrittura)
                && ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(riga.get().getSiteId());
    }

    private boolean puoScrivereComeOperaio(UUID tenantId, Persona persona, String utente, Set<String> autorita,
                                           LocalDate giorno) {
        Optional<Persona> me = personaDi(tenantId, utente);
        if (me.isEmpty()) {
            return false;
        }
        boolean sonoIo = me.get().getId().equals(persona.getId());
        if (sonoIo && (autorita.contains(ORE_EDIT) || autorita.contains(SQUADRA_EDIT))) {
            return true;
        }
        return me.get().isTeamLeader() && squadre.guidaLaSquadraDi(tenantId, me.get().getId(), persona.getId(), giorno)
                && autorita.contains(SQUADRA_EDIT);
    }

    /** Il capocantiere gestisce la ditta con {@code maestranze-personale}, gli altri con {@code maestranze-subappalto}. */
    private static boolean puoGestire(Persona persona, Set<String> autorita, boolean scrittura) {
        return tipiVisibili(autorita, scrittura).contains(persona.getKind());
    }

    private static Set<String> tipiVisibili(Set<String> autorita, boolean scrittura) {
        Set<String> tipi = new LinkedHashSet<>();
        if (autorita.contains(scrittura ? PERSONALE_EDIT : PERSONALE_VIEW)) {
            tipi.add("company");
        }
        if (autorita.contains(scrittura ? SUBAPPALTO_EDIT : SUBAPPALTO_VIEW)) {
            tipi.add("subcontract");
            tipi.add("piecework");
        }
        return tipi;
    }

    /** Il cantiere esiste in questa azienda ed è nell'ambito dell'utente; altrimenti 404 (non si rivela). */
    private void verificaCantiere(UUID tenantId, UUID siteId, String utente) {
        if (!persone.esisteCantiere(tenantId, siteId)
                || !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }

    private Optional<Persona> personaDi(UUID tenantId, String utente) {
        return persone.findFirstByTenantIdAndUserIdAndActiveTrueAndDeletedAtIsNull(tenantId, utente);
    }

    /**
     * La squadra di oggi della persona (voce 1.12r): il caposquadra e poi le persone attive che ha con sé, in ordine
     * di cognome; solo la persona se non è in una squadra.
     */
    private List<Persona> squadraDi(UUID tenantId, Persona persona) {
        var perPersona = squadre.perPersona(tenantId, squadre.oggi());
        var sua = perPersona.get(persona.getId());
        if (sua == null) {
            return List.of(persona);
        }
        Set<UUID> ids = new HashSet<>();
        perPersona.forEach((id, s) -> {
            if (s.squadId().equals(sua.squadId())) {
                ids.add(id);
            }
        });
        ids.add(persona.getId());
        return persone.findAllById(ids).stream()
                .filter(p -> p.getTenantId().equals(tenantId) && !p.isDeleted()
                        && (p.isActive() || p.getId().equals(persona.getId())))
                .sorted(Comparator.comparing((Persona p) -> !p.getId().equals(sua.leaderId()))
                        .thenComparing(Persona::getLastName, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Persona::getFirstName, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    private List<OraLavoro> righeDi(UUID tenantId, Collection<Persona> chi, LocalDate[] periodo) {
        return repository.findByTenantIdAndWorkerIdInAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(tenantId,
                chi.stream().map(Persona::getId).toList(), periodo[0], periodo[1]);
    }

    /** Il cantiere della persona in un giorno: quello della sua squadra, altrimenti quello salvato nella scheda. */
    private UUID cantiereDi(UUID tenantId, Persona persona, LocalDate giorno) {
        return squadre.di(tenantId, persona.getId(), giorno).map(AppartenenzeSquadra.Squadra::siteId)
                .orElse(persona.getSiteId());
    }

    /** {@code conUtente}: solo per il capocantiere si dice chi invia da sé le ore (voce 1.12f). */
    private OraLavoroDto.Vista vista(UUID tenantId, Persona me, List<Persona> elenco, List<OraLavoro> righe,
                                     boolean conUtente) {
        var perPersona = squadre.perPersona(tenantId, squadre.oggi());
        Set<UUID> idCantieri = new HashSet<>();
        elenco.stream().map(p -> perPersona.containsKey(p.getId()) ? perPersona.get(p.getId()).siteId() : p.getSiteId())
                .filter(Objects::nonNull).forEach(idCantieri::add);
        righe.forEach(r -> idCantieri.add(r.getSiteId()));
        List<OraLavoroDto.CantiereOre> cantieri = idCantieri.isEmpty() ? List.of()
                : repository.cantieri(tenantId, idCantieri).stream()
                        .map(c -> new OraLavoroDto.CantiereOre(UUID.fromString(c.getId()), c.getCode(), c.getName()))
                        .toList();
        return new OraLavoroDto.Vista(me == null ? null : OraLavoroDto.PersonaOre.from(me, perPersona.get(me.getId()),
                        false),
                elenco.stream().map(p -> OraLavoroDto.PersonaOre.from(p, perPersona.get(p.getId()), conUtente)).toList(),
                righe.stream().map(OraLavoroDto::from).toList(), cantieri);
    }

    private static boolean stessaChiave(OraLavoro r, OraLavoroDto.Input i) {
        return r.getWorkerId().equals(i.workerId()) && r.getSiteId().equals(i.siteId())
                && r.getWorkDate().equals(i.workDate());
    }

    private LocalDate[] periodo(LocalDate from, LocalDate to) {
        LocalDate da = from != null ? from : LocalDate.now(clock.withZone(FUSO));
        LocalDate a = to != null ? to : da;
        if (a.isBefore(da) || ChronoUnit.DAYS.between(da, a) > GIORNI_MASSIMI) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Periodo non valido (al massimo "
                    + GIORNI_MASSIMI + " giorni)");
        }
        return new LocalDate[] { da, a };
    }
}
