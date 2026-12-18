package it.civilbeefy.api.rapportini;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.allegati.FileAllegatiService;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Rapportino del giorno (voce 1.13a). I presenti vengono dalle ore del giorno ({@code work_hours}): ore effettive e
 * cassa integrazione, raggruppati per squadra, persona senza squadra e ditta in subappalto o cottimo; nessun costo.
 * Ogni operazione verifica che il cantiere sia dell'azienda e nell'ambito dell'utente, e filtra per tenant anche se
 * la RLS già protegge.
 */
@Service
public class RapportinoService {

    static final String VIEW_GIORNO = "rapportini-giorno:view";
    static final String VIEW_ARCHIVIO = "rapportini-archivio:view";
    static final String EDIT_GIORNO = "rapportini-giorno:edit";
    static final String GRUPPO_SQUADRA = "team";
    static final String GRUPPO_PERSONA = "person";
    static final String GRUPPO_DITTA = "company";

    /** Tipo di risorsa dei cantieri per l'ambito dei dati (lo governa il modulo cantieri). */
    private static final String TIPO_CANTIERE = "cantiere";
    /** L'archivio si legge al massimo per un anno alla volta. */
    private static final int GIORNI_ARCHIVIO = 366;
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    private final RapportinoRepository repository;
    private final LavorazioneRapportinoRepository lavorazioni;
    private final RaccontoRepository racconti;
    private final FileAllegatiService file;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public RapportinoService(RapportinoRepository repository, LavorazioneRapportinoRepository lavorazioni,
                             RaccontoRepository racconti, FileAllegatiService file, AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.lavorazioni = lavorazioni;
        this.racconti = racconti;
        this.file = file;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    /** Il rapportino di un cantiere in un giorno, con i presenti (anche se nessuno l'ha ancora iniziato). */
    @Transactional(readOnly = true)
    public RapportinoDto.Giorno giorno(UUID siteId, LocalDate date, String utente) {
        UUID tenantId = ContestoTenant.require();
        RapportinoDto.Cantiere cantiere = cantiere(tenantId, siteId, utente);
        Optional<Rapportino> rapportino = repository.findByTenantIdAndSiteIdAndReportDateAndDeletedAtIsNull(
                tenantId, siteId, date);
        if (rapportino.filter(Rapportino::isClosed).isPresent()) {
            Rapportino r = rapportino.get();
            return new RapportinoDto.Giorno(cantiere, date, RapportinoDto.from(r),
                    r.getSnapshot() == null ? List.of() : r.getSnapshot(), lavorazioniDi(tenantId, r), 0,
                    raccontiDi(tenantId, r));
        }
        List<RapportinoRepository.OraPresente> ore = repository.presenti(tenantId, siteId, date);
        int daConfermare = (int) ore.stream().filter(o -> !o.getConfirmed()).count();
        return new RapportinoDto.Giorno(cantiere, date, rapportino.map(RapportinoDto::from).orElse(null),
                gruppi(ore, true), rapportino.map(r -> lavorazioniDi(tenantId, r)).orElse(List.of()),
                daConfermare, rapportino.map(r -> raccontiDi(tenantId, r)).orElse(List.of()));
    }

    /**
     * Archivio di un cantiere: un giorno per ogni rapportino e per ogni giorno con ore ma senza rapportino
     * ({@code missing}), dal più recente.
     */
    @Transactional(readOnly = true)
    public RapportinoDto.Archivio archivio(UUID siteId, LocalDate from, LocalDate to, String utente) {
        UUID tenantId = ContestoTenant.require();
        RapportinoDto.Cantiere cantiere = cantiere(tenantId, siteId, utente);
        LocalDate a = to != null ? to : oggi();
        LocalDate da = from != null ? from : a.minusDays(6);
        if (a.isBefore(da) || ChronoUnit.DAYS.between(da, a) > GIORNI_ARCHIVIO) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Periodo non valido (al massimo "
                    + GIORNI_ARCHIVIO + " giorni)");
        }
        Map<LocalDate, RapportinoDto.Riepilogo> giorni = new TreeMap<>(Comparator.reverseOrder());
        for (RapportinoRepository.OreGiorno o : repository.orePerGiorno(tenantId, siteId, da, a)) {
            giorni.put(o.getDate(), new RapportinoDto.Riepilogo(o.getDate(), null, "missing", null,
                    (int) o.getPeople(), o.getHours()));
        }
        for (Rapportino r : repository.findByTenantIdAndSiteIdAndReportDateBetweenAndDeletedAtIsNullOrderByReportDateAsc(
                tenantId, siteId, da, a)) {
            RapportinoDto.Riepilogo ore = giorni.get(r.getReportDate());
            int persone = ore == null ? 0 : ore.people();
            BigDecimal totale = ore == null ? BigDecimal.ZERO : ore.hours();
            if (r.isClosed() && r.getSnapshot() != null) {
                persone = r.getSnapshot().stream().mapToInt(g -> g.people().size()).sum();
                totale = somma(r.getSnapshot().stream().map(RapportinoDto.Gruppo::hours).toList());
            }
            giorni.put(r.getReportDate(), new RapportinoDto.Riepilogo(r.getReportDate(), r.getId(), r.getStatus(),
                    r.getWeather(), persone, totale));
        }
        return new RapportinoDto.Archivio(cantiere, List.copyOf(giorni.values()));
    }

    /**
     * Upsert idempotente (anche dalla outbox): meteo e note; {@code status} chiude (fotografando i presenti) o
     * riapre. Un rapportino chiuso risponde 409 a ogni modifica che non sia la riapertura.
     */
    @Transactional
    public RapportinoDto upsert(UUID id, RapportinoDto.Input input, Long versioneAttesa, String utente) {
        UUID tenantId = ContestoTenant.require();
        cantiere(tenantId, input.siteId(), utente);
        if (input.reportDate().isAfter(oggi())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Il rapportino non può essere nel futuro");
        }
        Optional<Rapportino> esistente = rapportinoPer(tenantId, id, input.siteId(), input.reportDate());
        var at = clock.instant();
        Rapportino r = esistente.orElseGet(() -> new Rapportino(id, tenantId, input.siteId(), input.reportDate(),
                utente, at));
        boolean chiudi = Rapportino.CHIUSO.equals(input.status());
        // Senza versione la scrittura viene da una bozza nata offline (voce 4.4): non riapre un rapportino chiuso e
        // non sovrascrive meteo o note già scritti, ma restituisce un conflitto da risolvere (ADR 0029).
        if (r.isClosed()) {
            if (chiudi) {
                if (!stessiDati(r, input)) {
                    if (versioneAttesa == null) {
                        throw new ConflittoVersioneException(RapportinoDto.from(r));
                    }
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Il rapportino è chiuso: riaprilo per modificarlo");
                }
                return RapportinoDto.from(r);
            }
            if (versioneAttesa == null) {
                throw new ConflittoVersioneException(RapportinoDto.from(r));
            }
            verificaVersione(r, versioneAttesa);
            r.riapri(utente, at);
        } else if (esistente.isPresent()) {
            if (versioneAttesa == null && haDati(r) && !stessiDati(r, input)) {
                throw new ConflittoVersioneException(RapportinoDto.from(r));
            }
            verificaVersione(r, versioneAttesa);
        }
        r.scrivi(input.weather(), input.temperature(), input.weatherNote(), input.notes(), utente, at);
        if (chiudi) {
            r.chiudi(gruppi(repository.presenti(tenantId, r.getSiteId(), r.getReportDate()), false),
                    utente, at);
            cancellaAudio(tenantId, r, utente, at);
        }
        return RapportinoDto.from(repository.saveAndFlush(r));
    }

    /** Upsert idempotente delle lavorazioni di un gruppo; crea il rapportino se è la prima scrittura del giorno. */
    @Transactional
    public RapportinoDto.Lavorazione upsertLavorazione(UUID id, RapportinoDto.LavorazioneInput input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Rapportino r = apertoPerScrivere(tenantId, input.reportId(), input.siteId(), input.reportDate(), utente);
        var at = clock.instant();
        String chiave = input.groupKey().strip();
        Optional<LavorazioneRapportino> attiva = lavorazioni
                .findByTenantIdAndReportIdAndGroupKindAndGroupKeyAndDeletedAtIsNull(tenantId, r.getId(),
                        input.groupKind(), chiave);
        // Per id, se c'è; ma una riga cancellata non torna in vita se lo stesso gruppo ne ha già una attiva.
        Optional<LavorazioneRapportino> esistente = lavorazioni.findByIdAndTenantId(id, tenantId)
                .filter(l -> !l.isDeleted() || attiva.isEmpty())
                .or(() -> attiva);
        if (esistente.isPresent() && !(esistente.get().getReportId().equals(r.getId())
                && esistente.get().getGroupKind().equals(input.groupKind())
                && esistente.get().getGroupKey().equals(chiave))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "La lavorazione è di un altro rapportino o gruppo");
        }
        LavorazioneRapportino l = esistente.orElseGet(() -> new LavorazioneRapportino(id, tenantId, r.getId(),
                input.groupKind(), chiave, utente, at));
        l.scrivi(input.description(), utente, at);
        return RapportinoDto.Lavorazione.from(lavorazioni.saveAndFlush(l));
    }

    /** «Togli questa ditta»: cancellazione logica, idempotente (204 anche se non esiste: non si rivela). */
    @Transactional
    public void deleteLavorazione(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        Optional<LavorazioneRapportino> l = lavorazioni.findByIdAndTenantId(id, tenantId).filter(x -> !x.isDeleted());
        if (l.isEmpty()) {
            return;
        }
        Rapportino r = repository.findByIdAndTenantId(l.get().getReportId(), tenantId).orElseThrow();
        if (repository.cantiere(tenantId, r.getSiteId()).isEmpty()
                || !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.getSiteId())) {
            return;
        }
        if (r.isClosed()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il rapportino è chiuso: riaprilo per modificarlo");
        }
        var at = clock.instant();
        l.get().markDeleted(utente, at);
        r.tocca(utente, at);
        lavorazioni.flush();
    }

    /**
     * Il rapportino aperto su cui scrivere (lavorazioni, racconti), creato se è la prima scrittura del giorno: il
     * cantiere è nell'ambito dell'utente, il giorno non è nel futuro, un rapportino chiuso risponde 409.
     */
    @Transactional
    Rapportino apertoPerScrivere(UUID tenantId, UUID reportId, UUID siteId, LocalDate date, String utente) {
        cantiere(tenantId, siteId, utente);
        if (date.isAfter(oggi())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Il rapportino non può essere nel futuro");
        }
        var at = clock.instant();
        Rapportino r = rapportinoPer(tenantId, reportId, siteId, date)
                .orElseGet(() -> new Rapportino(reportId, tenantId, siteId, date, utente, at));
        if (r.isClosed()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il rapportino è chiuso: riaprilo per modificarlo");
        }
        r.tocca(utente, at);
        return repository.saveAndFlush(r);
    }

    /**
     * Controllo di riga delle foto del giorno ({@code daily_reports}, 4.5b): leggono chi vede il rapportino di un
     * cantiere del proprio ambito; scrive chi ha il permesso di modifica. Anche a rapportino chiuso: la foto scattata
     * senza rete può partire dopo la chiusura (le foto non fanno parte della fotografia di chiusura); la pagina le
     * mostra in sola lettura. La foto può arrivare prima del rapportino (offline): senza riga vale solo il permesso
     * di scrittura.
     */
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<Rapportino> r = repository.findByIdAndTenantId(id, tenantId);
        if (r.isEmpty()) {
            return scrittura;
        }
        if (r.get().isDeleted() || !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.get().getSiteId())) {
            return false;
        }
        return true;
    }

    /** Il rapportino (attivo) con questo id, se è nell'ambito dell'utente. */
    Optional<Rapportino> rapportino(UUID tenantId, UUID id, String utente) {
        return repository.findByIdAndTenantId(id, tenantId).filter(r -> !r.isDeleted())
                .filter(r -> ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.getSiteId()));
    }

    /** Alla chiusura l'audio dei racconti si cancella e resta il testo (decisione di Alex, domanda V2). */
    private void cancellaAudio(UUID tenantId, Rapportino r, String utente, java.time.Instant at) {
        List<Racconto> conAudio = racconti.findByTenantIdAndReportIdAndDeletedAtIsNullOrderByCreatedAtAsc(tenantId,
                r.getId()).stream().filter(Racconto::isHasAudio).toList();
        if (conAudio.isEmpty()) {
            return;
        }
        file.cancella(AllegatiRapportiniConfig.AUDIO_RACCONTI, conAudio.stream().map(Racconto::getId).toList(), utente);
        conAudio.forEach(x -> x.senzaAudio(utente, at));
        racconti.saveAll(conAudio);
    }

    private List<RaccontoDto> raccontiDi(UUID tenantId, Rapportino r) {
        return racconti.findByTenantIdAndReportIdAndDeletedAtIsNullOrderByCreatedAtAsc(tenantId, r.getId()).stream()
                .map(RaccontoDto::from).toList();
    }

    /** Scrittura partita da una copia vecchia: 409 con lo stato attuale (ADR 0018), non si sovrascrive. */
    private static void verificaVersione(Rapportino r, Long versioneAttesa) {
        if (versioneAttesa != null && versioneAttesa != r.getVersion()) {
            throw new ConflittoVersioneException(RapportinoDto.from(r));
        }
    }

    /** Il rapportino con questo id o, se non c'è, quello attivo dello stesso cantiere e giorno; 422 se non coincide. */
    private Optional<Rapportino> rapportinoPer(UUID tenantId, UUID id, UUID siteId, LocalDate date) {
        Optional<Rapportino> r = repository.findByIdAndTenantId(id, tenantId)
                .or(() -> repository.findByTenantIdAndSiteIdAndReportDateAndDeletedAtIsNull(tenantId, siteId, date));
        if (r.isPresent() && !(r.get().getSiteId().equals(siteId) && r.get().getReportDate().equals(date))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Il rapportino è di un altro cantiere o giorno");
        }
        return r;
    }

    /**
     * Gruppi dei presenti: una squadra per ogni squadra di cantiere in cui sono (il nome della squadra e, tra
     * parentesi, gli altri presenti), una scheda per chi della ditta non è in una squadra di questo cantiere, una per
     * ogni ditta in subappalto o cottimo. {@code conSuggerimenti} aggiunge le lavorazioni scritte nelle ore (non
     * servono nella fotografia di chiusura).
     */
    private List<RapportinoDto.Gruppo> gruppi(List<RapportinoRepository.OraPresente> ore, boolean conSuggerimenti) {
        Map<String, List<RapportinoRepository.OraPresente>> perGruppo = new LinkedHashMap<>();
        Map<String, String[]> chiavi = new HashMap<>();
        for (RapportinoRepository.OraPresente o : ore) {
            String[] gruppo = gruppoDi(o);
            String id = gruppo[0] + "|" + gruppo[1];
            chiavi.putIfAbsent(id, gruppo);
            perGruppo.computeIfAbsent(id, k -> new ArrayList<>()).add(o);
        }
        List<RapportinoDto.Gruppo> risultato = new ArrayList<>();
        perGruppo.forEach((id, membri) -> {
            String[] g = chiavi.get(id);
            String etichetta = switch (g[0]) {
                case GRUPPO_SQUADRA -> etichettaSquadra(membri);
                case GRUPPO_PERSONA -> nome(membri.get(0));
                default -> g[1];
            };
            List<RapportinoDto.Presente> persone = membri.stream().map(o -> new RapportinoDto.Presente(
                    UUID.fromString(o.getWorkerId()), nome(o), o.getQualification(), zero(o.getHours()),
                    zero(o.getCigHours()), o.getConfirmed())).toList();
            risultato.add(new RapportinoDto.Gruppo(g[0], g[1], etichetta, persone,
                    somma(persone.stream().map(RapportinoDto.Presente::hours).toList()),
                    somma(persone.stream().map(RapportinoDto.Presente::cigHours).toList()),
                    conSuggerimenti ? suggerimento(membri) : null));
        });
        risultato.sort(Comparator.comparingInt((RapportinoDto.Gruppo g) -> ordine(g.kind()))
                .thenComparing(RapportinoDto.Gruppo::label, String.CASE_INSENSITIVE_ORDER));
        return risultato;
    }

    private static String[] gruppoDi(RapportinoRepository.OraPresente o) {
        if (!"company".equals(o.getKind())) {
            String ditta = o.getCompanyName() == null || o.getCompanyName().isBlank() ? "Senza ditta"
                    : o.getCompanyName().strip();
            return new String[] { GRUPPO_DITTA, ditta };
        }
        if (o.getSquadId() != null) {
            return new String[] { GRUPPO_SQUADRA, o.getSquadId() };
        }
        return new String[] { GRUPPO_PERSONA, o.getWorkerId() };
    }

    /** «Squadra Verdi (Rossi, Bianchi)»: il nome della squadra e, tra parentesi, i presenti che non la guidano. */
    private static String etichettaSquadra(List<RapportinoRepository.OraPresente> membri) {
        RapportinoRepository.OraPresente primo = membri.get(0);
        String altri = membri.stream().filter(o -> !o.getWorkerId().equals(primo.getSquadLeaderId()))
                .map(RapportinoRepository.OraPresente::getLastName).collect(Collectors.joining(", "));
        return primo.getSquadName().strip() + (altri.isEmpty() ? "" : " (" + altri + ")");
    }

    /** Lavorazioni scritte nelle ore: una sola se tutti hanno scritto la stessa, altrimenti una riga per persona. */
    private static String suggerimento(List<RapportinoRepository.OraPresente> membri) {
        List<RapportinoRepository.OraPresente> conTesto = membri.stream()
                .filter(o -> o.getActivity() != null && !o.getActivity().isBlank()).toList();
        Set<String> diverse = conTesto.stream().map(o -> o.getActivity().strip())
                .collect(Collectors.toCollection(java.util.LinkedHashSet::new));
        if (diverse.isEmpty()) {
            return null;
        }
        if (diverse.size() == 1) {
            return diverse.iterator().next();
        }
        return conTesto.stream().map(o -> o.getLastName() + ": " + o.getActivity().strip())
                .collect(Collectors.joining("\n"));
    }

    private static int ordine(String tipo) {
        return switch (tipo) {
            case GRUPPO_SQUADRA -> 0;
            case GRUPPO_PERSONA -> 1;
            default -> 2;
        };
    }

    private static String nome(RapportinoRepository.OraPresente o) {
        return (o.getLastName() + " " + o.getFirstName()).strip();
    }

    private static BigDecimal zero(BigDecimal n) {
        return n == null ? BigDecimal.ZERO : n;
    }

    private static BigDecimal somma(List<BigDecimal> valori) {
        return valori.stream().filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static boolean stessiDati(Rapportino r, RapportinoDto.Input i) {
        return Objects.equals(r.getWeather(), i.weather())
                && (r.getTemperature() == null ? i.temperature() == null
                        : i.temperature() != null && r.getTemperature().compareTo(i.temperature()) == 0)
                && Objects.equals(r.getWeatherNote(), vuotoANull(i.weatherNote()))
                && Objects.equals(r.getNotes(), vuotoANull(i.notes()));
    }

    /** Meteo, temperatura o note già scritti: una scrittura senza versione non li sovrascrive. */
    private static boolean haDati(Rapportino r) {
        return r.getWeather() != null || r.getTemperature() != null || r.getWeatherNote() != null
                || r.getNotes() != null;
    }

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    private List<RapportinoDto.Lavorazione> lavorazioniDi(UUID tenantId, Rapportino r) {
        return lavorazioni.findByTenantIdAndReportIdAndDeletedAtIsNull(tenantId, r.getId()).stream()
                .map(RapportinoDto.Lavorazione::from).toList();
    }

    /** Il cantiere esiste in questa azienda ed è nell'ambito dell'utente; altrimenti 404 (non si rivela). */
    private RapportinoDto.Cantiere cantiere(UUID tenantId, UUID siteId, String utente) {
        return repository.cantiere(tenantId, siteId)
                .filter(c -> ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId))
                .map(c -> new RapportinoDto.Cantiere(UUID.fromString(c.getId()), c.getCode(), c.getName()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato"));
    }

    private LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }
}
