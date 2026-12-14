package it.civilbeefy.api.rapportini;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.notifiche.NotificaService;
import it.civilbeefy.api.notifiche.NuovaNotifica;
import it.civilbeefy.api.notifiche.Pubblico;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lista da fare (voce 1.13c, ADR 0047). Chi ha {@code rapportini-lista:edit} (capocantiere, Manager, Proprietà) crea,
 * gira, modifica e chiude i compiti dei cantieri del suo ambito. Chi lavora (operaio, caposquadra) legge solo i compiti
 * dati a lui o alla sua squadra, in «Le mie ore», e manda l'esito con il permesso delle ore: per i compiti di squadra
 * solo il caposquadra (decisione di Alex, domanda L2). Notifiche: ai destinatari quando arriva un compito, al
 * capocantiere quando il Manager gliene manda uno, a chi l'ha creato quando arriva un esito (domanda L4).
 */
@Service
public class CompitoService {

    static final String VIEW = "rapportini-lista:view";
    static final String EDIT = "rapportini-lista:edit";
    static final String ORE_VIEW = "maestranze-ore:view";
    static final String ORE_EDIT = "maestranze-ore:edit";

    private static final String TIPO_CANTIERE = "cantiere";
    private static final String LINK_LISTA = "/rapportini/lista";
    private static final String LINK_ORE = "/maestranze/ore";
    /** I compiti aperti dei giorni prima restano in vista per al massimo due mesi (lista) e due settimane (ore). */
    private static final int GIORNI_ARRETRATI_LISTA = 60;
    private static final int GIORNI_ARRETRATI_ORE = 14;
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    private final CompitoRepository repository;
    private final EsitoCompitoRepository esiti;
    private final RapportinoRepository rapportini;
    private final AmbitiDati ambiti;
    private final NotificaService notifiche;
    private final NamedParameterJdbcTemplate jdbc;
    private final Clock clock;

    public CompitoService(CompitoRepository repository, EsitoCompitoRepository esiti, RapportinoRepository rapportini,
                          AmbitiDati ambiti, NotificaService notifiche, NamedParameterJdbcTemplate jdbc, Clock clock) {
        this.repository = repository;
        this.esiti = esiti;
        this.rapportini = rapportini;
        this.ambiti = ambiti;
        this.notifiche = notifiche;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Lista di un cantiere: i compiti del giorno e quelli ancora aperti dei giorni prima («non fatto ieri»). */
    @Transactional(readOnly = true)
    public List<CompitoDto> lista(UUID siteId, LocalDate date, String utente) {
        UUID tenantId = ContestoTenant.require();
        cantiere(tenantId, siteId, utente);
        return dto(tenantId, repository.lista(tenantId, siteId, date, date.minusDays(GIORNI_ARRETRATI_LISTA)));
    }

    /** «Le mie ore»: i compiti dati alla persona collegata all'utente o alla sua squadra. */
    @Transactional(readOnly = true)
    public CompitoDto.Miei miei(LocalDate date, String utente) {
        UUID tenantId = ContestoTenant.require();
        LocalDate giorno = date != null ? date : oggi();
        Optional<CompitoRepository.Persona> persona = repository.persona(tenantId, utente, oggi());
        if (persona.isEmpty()) {
            return new CompitoDto.Miei(null, List.of());
        }
        UUID io = UUID.fromString(persona.get().getId());
        UUID squadra = squadraDi(persona.get());
        List<Compito> compiti = repository.miei(tenantId, json(io), squadra == null ? null : json(squadra), giorno,
                giorno.minusDays(GIORNI_ARRETRATI_ORE));
        List<CompitoDto> dto = dto(tenantId, compiti);
        List<CompitoDto.Mio> miei = new ArrayList<>();
        for (int i = 0; i < compiti.size(); i++) {
            miei.add(new CompitoDto.Mio(dto.get(i), puoDareEsito(compiti.get(i), persona.get())));
        }
        return new CompitoDto.Miei(io, miei);
    }

    /** Upsert idempotente (anche dalla outbox): creazione, modifica, giro dal Manager, «Segna come fatto / da fare». */
    @Transactional
    public CompitoDto upsert(UUID id, CompitoDto.Input input, String utente, String nome) {
        UUID tenantId = ContestoTenant.require();
        cantiere(tenantId, input.siteId(), utente);
        verificaDestinatari(tenantId, input);
        Instant at = clock.instant();
        Optional<Compito> esistente = repository.findByIdAndTenantId(id, tenantId);
        if (esistente.filter(Compito::isDeleted).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il compito è stato eliminato");
        }
        Compito c;
        boolean nuovo = esistente.isEmpty();
        if (nuovo) {
            String fase = input.stage() == null ? Compito.ASSEGNATO : input.stage();
            if (input.forwardedFrom() != null) {
                Compito origine = repository.findByIdAndTenantId(input.forwardedFrom(), tenantId)
                        .filter(o -> !o.isDeleted() && Compito.AL_CAPOCANTIERE.equals(o.getStage())
                                && o.getSiteId().equals(input.siteId()))
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                                "Il compito da girare non è del Manager o è di un altro cantiere"));
                fase = Compito.ASSEGNATO;
                c = new Compito(id, tenantId, input.siteId(), fase, origine.getId(), utente, nome, at);
            } else {
                c = new Compito(id, tenantId, input.siteId(), fase, null, utente, nome, at);
            }
        } else {
            c = esistente.get();
            if (!c.getSiteId().equals(input.siteId())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Non si cambia il cantiere");
            }
        }
        Set<UUID> primaPersone = nuovo ? Set.of() : new HashSet<>(c.getAssigneeWorkers());
        Set<UUID> primaSquadre = nuovo ? Set.of() : new HashSet<>(c.getAssigneeTeams());
        c.scrivi(input, utente, at);
        if (input.status() != null && !input.status().equals(c.getStatus())) {
            c.stato(input.status(), utente, at);
        }
        Compito salvato = repository.saveAndFlush(c);
        if (nuovo && Compito.AL_CAPOCANTIERE.equals(salvato.getStage())) {
            avvisa(capocantiere(tenantId, salvato.getSiteId()), utente, "Compito dal Manager: " + salvato.getTitle(),
                    corpo(salvato, nome), LINK_LISTA);
        } else if (Compito.ASSEGNATO.equals(salvato.getStage())) {
            // Solo i destinatari nuovi: una correzione del testo non riavvisa chi lo sapeva già.
            Set<UUID> persone = new HashSet<>(salvato.getAssigneeWorkers());
            persone.removeAll(primaPersone);
            Set<UUID> squadre = new HashSet<>(salvato.getAssigneeTeams());
            squadre.removeAll(primaSquadre);
            avvisa(utentiDi(tenantId, persone, squadre), utente, "Nuovo compito: " + salvato.getTitle(),
                    corpo(salvato, nome), LINK_ORE);
        }
        return dto(tenantId, List.of(salvato)).get(0);
    }

    /** Cancellazione logica, idempotente (204 anche se non esiste o non è nell'ambito: non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(c -> !c.isDeleted())
                .filter(c -> nelMioAmbito(tenantId, c.getSiteId(), utente))
                .ifPresent(c -> c.markDeleted(utente, clock.instant()));
        repository.flush();
    }

    /**
     * Esito di chi lavora (upsert idempotente). Quando tutti i destinatari hanno detto «fatto», il compito è fatto;
     * chi l'ha creato riceve una notifica a ogni esito nuovo o cambiato.
     */
    @Transactional
    public CompitoDto.Esito upsertEsito(UUID id, CompitoDto.EsitoInput input, String utente) {
        UUID tenantId = ContestoTenant.require();
        CompitoRepository.Persona persona = repository.persona(tenantId, utente, oggi())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Non sei nell'elenco del personale: chiedi al capocantiere"));
        Compito c = repository.findByIdAndTenantId(input.taskId(), tenantId)
                .filter(x -> !x.isDeleted() && Compito.ASSEGNATO.equals(x.getStage()))
                .filter(x -> puoDareEsito(x, persona))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compito non trovato"));
        UUID io = UUID.fromString(persona.getId());
        Instant at = clock.instant();
        Optional<EsitoCompito> perId = esiti.findByIdAndTenantId(id, tenantId).filter(e -> !e.isDeleted());
        if (perId.isPresent() && !(perId.get().getTaskId().equals(c.getId()) && perId.get().getWorkerId().equals(io))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "L'esito è di un altro compito");
        }
        Optional<EsitoCompito> esistente = perId
                .or(() -> esiti.findByTenantIdAndTaskIdAndWorkerIdAndDeletedAtIsNull(tenantId, c.getId(), io));
        boolean cambiato = esistente.isEmpty() || esistente.get().isDone() != input.done();
        EsitoCompito e = esistente.orElseGet(() -> new EsitoCompito(id, tenantId, c.getId(), io, utente, at));
        e.scrivi(input.done(), input.note(), utente, at);
        EsitoCompito salvato = esiti.saveAndFlush(e);
        if (input.done() && !Compito.FATTO.equals(c.getStatus()) && tuttiFatti(tenantId, c)) {
            c.stato(Compito.FATTO, utente, at);
            repository.saveAndFlush(c);
        }
        if (cambiato && c.getCreatedBy() != null && !c.getCreatedBy().equals(utente)) {
            avvisa(utentiNoti(tenantId, List.of(c.getCreatedBy())), utente,
                    (input.done() ? "Fatto: " : "Non fatto: ") + c.getTitle(),
                    persona.getName() + (salvato.getNote() == null ? "" : "\n\n" + salvato.getNote()), LINK_LISTA);
        }
        return new CompitoDto.Esito(salvato.getId(), salvato.getTaskId(), io, persona.getName(), salvato.isDone(),
                salvato.getNote(), salvato.getUpdatedAt(), salvato.getVersion());
    }

    /** Controllo di riga delle foto del compito: chi gestisce la lista del cantiere, o un destinatario (lettura). */
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<Compito> c = repository.findByIdAndTenantId(id, tenantId);
        if (c.isEmpty()) {
            // La foto può arrivare prima del compito (coda offline): la si accetta, la riga verrà verificata.
            return scrittura && autorita.contains(EDIT);
        }
        if (c.get().isDeleted()) {
            return false;
        }
        if (autorita.contains(EDIT) && nelMioAmbito(tenantId, c.get().getSiteId(), utente)) {
            return true;
        }
        return !scrittura && Compito.ASSEGNATO.equals(c.get().getStage())
                && repository.persona(tenantId, utente, oggi()).filter(p -> destinatario(c.get(), p)).isPresent();
    }

    /** Controllo di riga delle foto di un esito: chi l'ha mandato, o chi gestisce la lista del cantiere (lettura). */
    public boolean puoAccedereEsito(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<EsitoCompito> e = esiti.findByIdAndTenantId(id, tenantId);
        if (e.isEmpty()) {
            return scrittura && autorita.contains(ORE_EDIT);
        }
        if (e.get().isDeleted()) {
            return false;
        }
        boolean mio = repository.persona(tenantId, utente, oggi())
                .filter(p -> p.getId().equals(e.get().getWorkerId().toString())).isPresent();
        if (mio) {
            return true;
        }
        return !scrittura && autorita.contains(EDIT) && repository.findByIdAndTenantId(e.get().getTaskId(), tenantId)
                .filter(c -> nelMioAmbito(tenantId, c.getSiteId(), utente)).isPresent();
    }

    /**
     * Persone e squadre esistono nell'azienda; una squadra è una squadra di cantiere attiva dello stesso cantiere del
     * compito e con un caposquadra, che ne segna l'esito (voce 1.12o: non più il caposquadra). Le attrezzature pure.
     */
    private void verificaDestinatari(UUID tenantId, CompitoDto.Input input) {
        Set<UUID> ids = new HashSet<>(input.assigneeWorkers());
        Map<UUID, CompitoRepository.PersonaBreve> trovate = ids.isEmpty() ? Map.of()
                : repository.persone(tenantId, ids).stream()
                        .collect(Collectors.toMap(p -> UUID.fromString(p.getId()), Function.identity()));
        Set<UUID> squadreIndicate = new HashSet<>(input.assigneeTeams());
        Map<UUID, CompitoRepository.SquadraBreve> squadre = squadreIndicate.isEmpty() ? Map.of()
                : repository.squadre(tenantId, squadreIndicate).stream()
                        .collect(Collectors.toMap(q -> UUID.fromString(q.getId()), Function.identity()));
        if (!trovate.keySet().containsAll(ids) || !squadre.keySet().containsAll(squadreIndicate)
                || squadre.values().stream().anyMatch(q -> !q.getActive() || q.getLeaderId() == null
                        || !UUID.fromString(q.getSiteId()).equals(input.siteId()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Persona o squadra non trovata");
        }
        Set<UUID> mezzi = new HashSet<>(input.equipmentIds());
        if (!mezzi.isEmpty() && repository.mezzi(tenantId, mezzi).size() != mezzi.size()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Attrezzatura non trovata");
        }
    }

    /** Tutti i destinatari (le persone e, per le squadre, il caposquadra) hanno mandato «fatto». */
    private boolean tuttiFatti(UUID tenantId, Compito c) {
        Set<UUID> attesi = new HashSet<>(c.getAssigneeWorkers());
        if (!c.getAssigneeTeams().isEmpty()) {
            repository.squadre(tenantId, c.getAssigneeTeams()).stream().filter(q -> q.getLeaderId() != null)
                    .forEach(q -> attesi.add(UUID.fromString(q.getLeaderId())));
        }
        Set<UUID> fatti = esiti.findByTenantIdAndTaskIdInAndDeletedAtIsNull(tenantId, List.of(c.getId())).stream()
                .filter(EsitoCompito::isDone).map(EsitoCompito::getWorkerId).collect(Collectors.toSet());
        return !attesi.isEmpty() && fatti.containsAll(attesi);
    }

    /** L'esito lo manda la persona a cui è dato il compito, o il caposquadra per la sua squadra (domanda L2). */
    private static boolean puoDareEsito(Compito c, CompitoRepository.Persona p) {
        UUID io = UUID.fromString(p.getId());
        UUID squadra = squadraDi(p);
        return c.getAssigneeWorkers().contains(io)
                || (squadra != null && io.toString().equals(p.getSquadLeaderId())
                        && c.getAssigneeTeams().contains(squadra));
    }

    private static boolean destinatario(Compito c, CompitoRepository.Persona p) {
        UUID squadra = squadraDi(p);
        return c.getAssigneeWorkers().contains(UUID.fromString(p.getId()))
                || (squadra != null && c.getAssigneeTeams().contains(squadra));
    }

    /** La squadra in cui la persona sta oggi, se ne ha una (voce 1.12o). */
    private static UUID squadraDi(CompitoRepository.Persona p) {
        return p.getSquadId() == null ? null : UUID.fromString(p.getSquadId());
    }

    private static String json(UUID id) {
        return "[\"" + id + "\"]";
    }

    /** Dto con nomi di persone, squadre e attrezzature, esiti e giri, letti in blocco. */
    private List<CompitoDto> dto(UUID tenantId, List<Compito> compiti) {
        if (compiti.isEmpty()) {
            return List.of();
        }
        Set<UUID> persone = new HashSet<>();
        Set<UUID> squadreDi = new HashSet<>();
        Set<UUID> mezzi = new HashSet<>();
        List<UUID> ids = new ArrayList<>();
        for (Compito c : compiti) {
            persone.addAll(c.getAssigneeWorkers());
            squadreDi.addAll(c.getAssigneeTeams());
            mezzi.addAll(c.getEquipmentIds());
            ids.add(c.getId());
        }
        List<EsitoCompito> tuttiEsiti = esiti.findByTenantIdAndTaskIdInAndDeletedAtIsNull(tenantId, ids);
        tuttiEsiti.forEach(e -> persone.add(e.getWorkerId()));
        // Un compito di prima della voce 1.12o può avere ancora l'id del caposquadra al posto della squadra: se non è
        // una squadra si legge come persona e si mostra «Squadra <cognome>».
        Map<UUID, CompitoRepository.SquadraBreve> nomiSquadre = squadreDi.isEmpty() ? Map.of()
                : repository.squadre(tenantId, squadreDi).stream()
                        .collect(Collectors.toMap(q -> UUID.fromString(q.getId()), Function.identity()));
        squadreDi.stream().filter(t -> !nomiSquadre.containsKey(t)).forEach(persone::add);
        Map<UUID, CompitoRepository.PersonaBreve> nomi = persone.isEmpty() ? Map.of()
                : repository.persone(tenantId, persone).stream()
                        .collect(Collectors.toMap(p -> UUID.fromString(p.getId()), Function.identity()));
        Map<UUID, String> nomiMezzi = mezzi.isEmpty() ? Map.of()
                : repository.mezzi(tenantId, mezzi).stream()
                        .collect(Collectors.toMap(m -> UUID.fromString(m.getId()), CompitoRepository.MezzoBreve::getName));
        Map<UUID, Long> giri = new HashMap<>();
        repository.giri(tenantId, ids).forEach(g -> giri.put(g.getId(), g.getForwards()));
        Map<UUID, List<CompitoDto.Esito>> esitiPerCompito = tuttiEsiti.stream().collect(Collectors.groupingBy(
                EsitoCompito::getTaskId, Collectors.mapping(e -> new CompitoDto.Esito(e.getId(), e.getTaskId(),
                        e.getWorkerId(), nome(nomi.get(e.getWorkerId())), e.isDone(), e.getNote(), e.getUpdatedAt(),
                        e.getVersion()), Collectors.toList())));
        return compiti.stream().map(c -> {
            List<CompitoDto.Destinatario> destinatari = new ArrayList<>();
            c.getAssigneeTeams().forEach(t -> destinatari.add(new CompitoDto.Destinatario("team", t,
                    nomiSquadre.containsKey(t) ? nomiSquadre.get(t).getName()
                            : "Squadra " + Optional.ofNullable(nomi.get(t))
                                    .map(CompitoRepository.PersonaBreve::getLastName).orElse("?"))));
            c.getAssigneeWorkers().forEach(w -> destinatari.add(new CompitoDto.Destinatario("worker", w,
                    nome(nomi.get(w)))));
            List<CompitoDto.Mezzo> attrezzi = c.getEquipmentIds().stream()
                    .map(m -> new CompitoDto.Mezzo(m, nomiMezzi.getOrDefault(m, "Attrezzatura tolta"))).toList();
            return new CompitoDto(c.getId(), c.getSiteId(), c.getTitle(), c.getDetails(), c.getDueDate(),
                    c.getLatitude(), c.getLongitude(), c.getAssigneeWorkers(), c.getAssigneeTeams(), destinatari,
                    c.getEquipmentIds(), attrezzi, c.getStage(), c.getStatus(), c.getDoneBy(), c.getDoneAt(),
                    c.getForwardedFrom(), giri.getOrDefault(c.getId(), 0L).intValue(), c.getCreatedBy(),
                    c.getCreatedByName(), c.getCreatedAt(), esitiPerCompito.getOrDefault(c.getId(), List.of()),
                    c.getVersion());
        }).toList();
    }

    private static String nome(CompitoRepository.PersonaBreve p) {
        return p == null ? "Persona tolta" : (p.getLastName() + " " + p.getFirstName()).strip();
    }

    private static String corpo(Compito c, String nome) {
        String testo = c.getDetails() == null ? "" : c.getDetails();
        return testo + (nome == null || nome.isBlank() ? "" : (testo.isEmpty() ? "" : "\n\n") + "Da " + nome);
    }

    /** Utenti collegati alle persone indicate e ai membri (attivi) delle squadre indicate. */
    private Set<String> utentiDi(UUID tenantId, Collection<UUID> persone, Collection<UUID> squadre) {
        if (persone.isEmpty() && squadre.isEmpty()) {
            return Set.of();
        }
        List<UUID> p = persone.isEmpty() ? List.of(new UUID(0, 0)) : List.copyOf(persone);
        List<UUID> s = squadre.isEmpty() ? List.of(new UUID(0, 0)) : List.copyOf(squadre);
        return new LinkedHashSet<>(jdbc.queryForList("""
                SELECT w.user_id FROM workers w
                JOIN app_users u ON u.tenant_id = w.tenant_id AND u.user_id = w.user_id
                WHERE w.tenant_id = :tenantId AND w.active AND w.deleted_at IS NULL AND w.user_id IS NOT NULL
                  AND (w.id IN (:persone)
                       OR EXISTS (SELECT 1 FROM squadra_membri m
                                  WHERE m.tenant_id = w.tenant_id AND m.worker_id = w.id AND m.squad_id IN (:squadre)
                                    AND m.deleted_at IS NULL AND m.valid_from <= :oggi
                                    AND (m.valid_until IS NULL OR m.valid_until >= :oggi)))
                """, new MapSqlParameterSource("tenantId", tenantId).addValue("persone", p).addValue("squadre", s)
                        .addValue("oggi", oggi()),
                String.class));
    }

    /** I capocantiere del cantiere (persone con quel cantiere e ruolo capocantiere) e il responsabile del cantiere. */
    private Set<String> capocantiere(UUID tenantId, UUID siteId) {
        return new LinkedHashSet<>(jdbc.queryForList("""
                SELECT u.user_id FROM app_users u
                WHERE u.tenant_id = :tenantId
                  AND (u.user_id = (SELECT manager_id FROM sites WHERE id = :siteId AND tenant_id = :tenantId)
                       OR EXISTS (SELECT 1 FROM workers w
                                  JOIN user_roles ur ON ur.tenant_id = w.tenant_id AND ur.user_id = w.user_id
                                  JOIN tenant_roles r ON r.id = ur.role_id
                                  WHERE w.tenant_id = u.tenant_id AND w.user_id = u.user_id
                                    AND cantiere_persona(w.tenant_id, w.id, oggi_roma()) = :siteId
                                    AND w.active AND w.deleted_at IS NULL AND r.code = 'capocantiere'))
                """, new MapSqlParameterSource("tenantId", tenantId).addValue("siteId", siteId), String.class));
    }

    private Set<String> utentiNoti(UUID tenantId, List<String> utenti) {
        return new LinkedHashSet<>(jdbc.queryForList(
                "SELECT user_id FROM app_users WHERE tenant_id = :tenantId AND user_id IN (:utenti)",
                new MapSqlParameterSource("tenantId", tenantId).addValue("utenti", utenti), String.class));
    }

    private void avvisa(Set<String> destinatari, String autore, String titolo, String corpo, String link) {
        for (String d : destinatari) {
            if (!d.equals(autore)) {
                notifiche.send(NuovaNotifica.system("todo.task", titolo, corpo, link, Pubblico.user(d), false,
                        false));
            }
        }
    }

    private boolean nelMioAmbito(UUID tenantId, UUID siteId, String utente) {
        return ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId);
    }

    /** Il cantiere esiste in questa azienda ed è nell'ambito dell'utente; altrimenti 404 (non si rivela). */
    private void cantiere(UUID tenantId, UUID siteId, String utente) {
        if (rapportini.cantiere(tenantId, siteId).isEmpty() || !nelMioAmbito(tenantId, siteId, utente)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }

    private LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }
}
