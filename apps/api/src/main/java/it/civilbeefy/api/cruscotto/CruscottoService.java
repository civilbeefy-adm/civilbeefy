package it.civilbeefy.api.cruscotto;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiFunction;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.CalendariCantieri;
import it.civilbeefy.api.condiviso.CalendarioLavorativo;
import it.civilbeefy.api.condiviso.CostoNoleggio;
import it.civilbeefy.api.contabilita.CostiIndustrialiService;
import it.civilbeefy.api.cruscotto.CruscottoDto.Categoria;
import it.civilbeefy.api.cruscotto.CruscottoDto.CostiCantiere;
import it.civilbeefy.api.cruscotto.CruscottoDto.CostiOperativi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Mese;
import it.civilbeefy.api.cruscotto.CruscottoDto.Numeri;
import it.civilbeefy.api.cruscotto.CruscottoDto.NumeriCantiere;
import it.civilbeefy.api.cruscotto.CruscottoDto.Oggi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Presenze;
import it.civilbeefy.api.cruscotto.CruscottoDto.RapportinoOggi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Scadenza;
import it.civilbeefy.api.cruscotto.CruscottoDto.SegnalazioneAperta;
import it.civilbeefy.api.cruscotto.CruscottoDto.Segnalazioni;
import it.civilbeefy.api.cruscotto.CruscottoDto.Settimana;
import it.civilbeefy.api.cruscotto.CruscottoDto.StatoCantiere;
import it.civilbeefy.api.cruscotto.CruscottoDto.StatoCantieri;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Numeri della Dashboard (voce 1.8d, ADR 0048). Legge con query proprie le tabelle dei moduli di dominio (ore,
 * rapportini, DDT, attrezzature, compiti, cantieri) senza dipendere dalle loro classi: è un modulo di
 * orchestrazione in sola lettura, senza tabelle.
 *
 * <p>Sicurezza: ogni query filtra per {@code tenant_id} (oltre alla RLS) e, dove i dati sono di un cantiere, per
 * l'ambito dell'utente ({@link AmbitiDati}, tipo {@code cantiere}): con ruoli «assegnati» solo i cantieri di cui è
 * responsabile. I permessi dei blocchi li controlla il controller; qui si decide solo cosa mostrare dentro
 * «Operativa di oggi» e se il semaforo porta i numeri dei costi.
 */
@Service
public class CruscottoService {

    static final String TIPO_CANTIERE = "cantiere";
    static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    /** Ore inviate da confermare: solo quelle degli ultimi giorni (le più vecchie sono un altro problema). */
    static final int GIORNI_ORE_DA_CONFERMARE = 7;
    /** Compiti aperti in ritardo e rapportini non chiusi: oltre questa finestra non sono più «di oggi». */
    static final int GIORNI_ARRETRATI = 30;
    /** Come «Le mie ore» (voce 1.13c): i compiti dati alla persona negli ultimi 14 giorni. */
    static final int GIORNI_ARRETRATI_MIEI = 14;
    static final int SETTIMANE = 8;
    static final int GIORNI_SCADENZE = 30;
    static final int MESI_ANDAMENTO = 12;
    static final int MAX_GIORNI_PERIODO = 366;

    private static final String ORE = "COALESCE(h.manager_hours, h.worker_hours, 0)";

    private final NamedParameterJdbcTemplate jdbc;
    private final AmbitiDati ambiti;
    private final ObjectMapper json;
    private final Clock clock;
    private final CalendariCantieri calendari;
    private final CostiIndustrialiService costiIndustriali;

    public CruscottoService(NamedParameterJdbcTemplate jdbc, AmbitiDati ambiti, ObjectMapper json, Clock clock,
                            CalendariCantieri calendari, CostiIndustrialiService costiIndustriali) {
        this.calendari = calendari;
        this.costiIndustriali = costiIndustriali;
        this.jdbc = jdbc;
        this.ambiti = ambiti;
        this.json = json;
        this.clock = clock;
    }

    LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }

    // ---------------------------------------------------------------- Operativa di oggi

    @Transactional(readOnly = true)
    public Oggi oggi(String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        LocalDate oggi = oggi();
        AmbitoRisorse ambito = ambito(tenantId, utente);

        Integer oreDaConfermare = null;
        if (autorita.contains(Permessi.PERSONALE_VIEW)) {
            MapSqlParameterSource p = base(tenantId).addValue("oggi", oggi)
                    .addValue("da", oggi.minusDays(GIORNI_ORE_DA_CONFERMARE));
            oreDaConfermare = conta("""
                    SELECT count(*) FROM work_hours h WHERE h.tenant_id = :t AND h.deleted_at IS NULL
                      AND h.worker_sent_at IS NOT NULL AND h.confirmed_at IS NULL AND h.work_date BETWEEN :da AND :oggi
                    """ + siti("h.site_id", ambito, p), p);
        }
        Integer ddt = null;
        if (autorita.contains(Permessi.DDT_VIEW)) {
            MapSqlParameterSource p = base(tenantId);
            ddt = conta("""
                    SELECT count(*) FROM delivery_notes d WHERE d.tenant_id = :t AND d.deleted_at IS NULL
                      AND d.status = 'to_review'
                    """ + siti("d.site_id", ambito, p), p);
        }
        Integer segnalazioni = null;
        if (autorita.contains(Permessi.SEGNALAZIONI_EDIT)) {
            MapSqlParameterSource p = base(tenantId);
            segnalazioni = conta("""
                    SELECT count(*) FROM equipment_reports r WHERE r.tenant_id = :t AND r.deleted_at IS NULL
                      AND r.status <> 'closed'
                    """ + sitiOSenza("r.site_id", ambito, p), p);
        }
        Integer compiti = null;
        if (autorita.contains(Permessi.LISTA_VIEW)) {
            MapSqlParameterSource p = base(tenantId).addValue("oggi", oggi)
                    .addValue("da", oggi.minusDays(GIORNI_ARRETRATI));
            compiti = conta("""
                    SELECT count(*) FROM todo_tasks c WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                      AND c.status = 'open' AND c.due_date BETWEEN :da AND :oggi
                    """ + siti("c.site_id", ambito, p), p);
        }
        Integer rapportini = null;
        if (autorita.contains(Permessi.RAPPORTINO_VIEW)) {
            MapSqlParameterSource p = base(tenantId).addValue("oggi", oggi)
                    .addValue("da", oggi.minusDays(GIORNI_ARRETRATI));
            rapportini = conta("""
                    SELECT count(*) FROM daily_reports r WHERE r.tenant_id = :t AND r.deleted_at IS NULL
                      AND r.status = 'open' AND r.report_date >= :da AND r.report_date < :oggi
                    """ + siti("r.site_id", ambito, p), p);
        }

        // Chi lavora: i suoi compiti e le sue ore di oggi, tramite la persona collegata all'utente.
        Integer mieiCompiti = null;
        Boolean oreDaInviare = null;
        if (autorita.contains(Permessi.ORE_VIEW)) {
            Persona io = persona(tenantId, utente, oggi);
            if (io != null) {
                mieiCompiti = mieiCompiti(tenantId, io, oggi);
                if (autorita.contains(Permessi.ORE_EDIT)) {
                    oreDaInviare = feriale(oggi) && conta("""
                            SELECT count(*) FROM work_hours h WHERE h.tenant_id = :t AND h.deleted_at IS NULL
                              AND h.worker_id = :w AND h.work_date = :oggi
                              AND (h.worker_sent_at IS NOT NULL OR h.manager_hours IS NOT NULL OR h.confirmed_at IS NOT NULL)
                            """, base(tenantId).addValue("w", io.id()).addValue("oggi", oggi)) == 0;
                }
            }
        }
        return new Oggi(oggi, oreDaConfermare, ddt, segnalazioni, compiti, mieiCompiti, oreDaInviare, rapportini);
    }

    /** La persona dell'utente e la squadra in cui sta, cioè il suo caposquadra (ADR 0066). */
    private record Persona(UUID id, UUID squadraId) {
    }

    private Persona persona(UUID tenantId, String utente, LocalDate oggi) {
        List<Persona> trovate = jdbc.query("""
                SELECT w.id, caposquadra_di(w.tenant_id, w.id)
                FROM workers w
                WHERE w.tenant_id = :t AND w.user_id = :u AND w.active AND w.deleted_at IS NULL LIMIT 1
                """, base(tenantId).addValue("u", utente).addValue("oggi", oggi),
                (rs, i) -> new Persona(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)));
        return trovate.isEmpty() ? null : trovate.getFirst();
    }

    private int mieiCompiti(UUID tenantId, Persona io, LocalDate oggi) {
        UUID squadra = io.squadraId();
        MapSqlParameterSource p = base(tenantId).addValue("oggi", oggi)
                .addValue("da", oggi.minusDays(GIORNI_ARRETRATI_MIEI)).addValue("io", arrayJson(io.id()));
        String perSquadra = "";
        if (squadra != null) {
            p.addValue("squadra", arrayJson(squadra));
            perSquadra = " OR c.assignee_teams @> CAST(:squadra AS jsonb)";
        }
        return conta("""
                SELECT count(*) FROM todo_tasks c WHERE c.tenant_id = :t AND c.deleted_at IS NULL
                  AND c.stage = 'assigned' AND c.status = 'open' AND c.due_date BETWEEN :da AND :oggi
                  AND (c.assignee_workers @> CAST(:io AS jsonb)""" + perSquadra + ")", p);
    }

    // ---------------------------------------------------------------- Rapportino di oggi

    @Transactional(readOnly = true)
    public List<RapportinoOggi> rapportiniDiOggi(String utente) {
        UUID tenantId = ContestoTenant.require();
        MapSqlParameterSource p = base(tenantId).addValue("oggi", oggi());
        return jdbc.query("""
                SELECT s.id, s.code, s.name, COALESCE(o.persone, 0), COALESCE(o.ore, 0), r.status
                FROM sites s
                LEFT JOIN (SELECT h.site_id, count(DISTINCT h.worker_id) FILTER (WHERE %1$s > 0) AS persone,
                                  sum(%1$s) AS ore
                           FROM work_hours h WHERE h.tenant_id = :t AND h.deleted_at IS NULL AND h.work_date = :oggi
                           GROUP BY h.site_id) o ON o.site_id = s.id
                LEFT JOIN daily_reports r ON r.tenant_id = s.tenant_id AND r.site_id = s.id AND r.report_date = :oggi
                                          AND r.deleted_at IS NULL
                WHERE s.tenant_id = :t AND s.deleted_at IS NULL AND s.status = 'running'
                """.formatted(ORE) + siti("s.id", ambito(tenantId, utente), p) + " ORDER BY s.name LIMIT 50", p,
                (rs, i) -> new RapportinoOggi(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getInt(4), soldi(rs.getBigDecimal(5)),
                        rs.getString(6) == null ? "missing" : rs.getString(6)));
    }

    // ---------------------------------------------------------------- Ore e presenze

    @Transactional(readOnly = true)
    public Presenze presenze(String utente) {
        UUID tenantId = ContestoTenant.require();
        return presenze(tenantId, ambito(tenantId, utente), oggi());
    }

    private Presenze presenze(UUID tenantId, AmbitoRisorse ambito, LocalDate oggi) {
        LocalDate primoLunedi = oggi.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).minusWeeks(SETTIMANE - 1);
        MapSqlParameterSource p = base(tenantId).addValue("da", primoLunedi).addValue("oggi", oggi);
        String filtro = siti("h.site_id", ambito, p);
        Map<LocalDate, Settimana> perSettimana = new HashMap<>();
        jdbc.query("""
                SELECT CAST(date_trunc('week', h.work_date) AS date), sum(%1$s),
                       count(DISTINCT h.worker_id) FILTER (WHERE %1$s > 0)
                FROM work_hours h WHERE h.tenant_id = :t AND h.deleted_at IS NULL AND h.work_date BETWEEN :da AND :oggi
                """.formatted(ORE) + filtro + " GROUP BY 1", p, rs -> {
            LocalDate lunedi = rs.getObject(1, LocalDate.class);
            perSettimana.put(lunedi, new Settimana(lunedi, soldi(rs.getBigDecimal(2)), rs.getInt(3)));
        });
        List<Settimana> settimane = new ArrayList<>();
        for (int i = 0; i < SETTIMANE; i++) {
            LocalDate lunedi = primoLunedi.plusWeeks(i);
            settimane.add(perSettimana.getOrDefault(lunedi, new Settimana(lunedi, BigDecimal.ZERO.setScale(2), 0)));
        }
        Object[] oggiRiga = jdbc.queryForObject("""
                SELECT count(DISTINCT h.worker_id) FILTER (WHERE %1$s > 0), COALESCE(sum(%1$s), 0)
                FROM work_hours h WHERE h.tenant_id = :t AND h.deleted_at IS NULL AND h.work_date = :oggi
                """.formatted(ORE) + filtro, p, (rs, i) -> new Object[] { rs.getInt(1), rs.getBigDecimal(2) });
        return new Presenze(oggi, (Integer) oggiRiga[0], soldi((BigDecimal) oggiRiga[1]), settimane);
    }

    // ---------------------------------------------------------------- Scadenze

    @Transactional(readOnly = true)
    public List<Scadenza> scadenze(String utente) {
        UUID tenantId = ContestoTenant.require();
        LocalDate oggi = oggi();
        MapSqlParameterSource p = base(tenantId).addValue("limite", oggi.plusDays(GIORNI_SCADENZE));
        String filtro = "";
        AmbitoRisorse ambito = ambito(tenantId, utente);
        if (ambito instanceof AmbitoRisorse.Insieme(Set<UUID> id)) {
            if (id.isEmpty()) {
                return List.of();
            }
            p.addValue("siti", id);
            // Noleggi e acquisti stanno su un cantiere; il parco di proprietà conta dove è caricato.
            filtro = """
                     AND ((e.origin <> 'owned' AND e.site_id IN (:siti)) OR (e.origin = 'owned' AND EXISTS (
                        SELECT 1 FROM equipment_assignments a WHERE a.tenant_id = e.tenant_id AND a.equipment_id = e.id
                          AND a.deleted_at IS NULL AND a.site_id IN (:siti))))
                    """;
        }
        List<Scadenza> scadenze = new ArrayList<>();
        jdbc.query("""
                SELECT e.id, e.name, e.origin, e.inspection_due, e.insurance_due, e.maintenance_due, e.rental_to, s.name
                FROM equipment e LEFT JOIN sites s ON s.id = e.site_id AND s.tenant_id = e.tenant_id
                WHERE e.tenant_id = :t AND e.deleted_at IS NULL AND e.sold_on IS NULL AND e.returned_on IS NULL
                  AND (e.inspection_due <= :limite OR e.insurance_due <= :limite OR e.maintenance_due <= :limite
                       OR (e.origin = 'rented' AND e.rental_to <= :limite))
                """ + filtro, p, rs -> {
            UUID id = rs.getObject(1, UUID.class);
            String nome = rs.getString(2);
            String cantiere = rs.getString(8);
            String[] tipi = { "inspection", "insurance", "maintenance", "rental_end" };
            for (int c = 0; c < tipi.length; c++) {
                LocalDate data = rs.getObject(4 + c, LocalDate.class);
                if (c == 3 && !"rented".equals(rs.getString(3))) {
                    continue;
                }
                if (data != null && !data.isAfter(oggi.plusDays(GIORNI_SCADENZE))) {
                    scadenze.add(new Scadenza(id, nome, tipi[c], data, ChronoUnit.DAYS.between(oggi, data), cantiere));
                }
            }
        });
        scadenze.sort((a, b) -> a.date().compareTo(b.date()));
        return scadenze.size() > 30 ? scadenze.subList(0, 30) : scadenze;
    }

    // ---------------------------------------------------------------- Segnalazioni aperte

    @Transactional(readOnly = true)
    public Segnalazioni segnalazioni(String utente) {
        UUID tenantId = ContestoTenant.require();
        MapSqlParameterSource p = base(tenantId);
        String filtro = sitiOSenza("r.site_id", ambito(tenantId, utente), p);
        int[] conteggi = jdbc.queryForObject("""
                SELECT count(*), count(*) FILTER (WHERE r.kind = 'fault') FROM equipment_reports r
                WHERE r.tenant_id = :t AND r.deleted_at IS NULL AND r.status <> 'closed'
                """ + filtro, p, (rs, i) -> new int[] { rs.getInt(1), rs.getInt(2) });
        List<SegnalazioneAperta> ultime = jdbc.query("""
                SELECT r.id, e.name, r.kind, r.status, left(r.description, 140), s.name, r.created_at
                FROM equipment_reports r
                JOIN equipment e ON e.id = r.equipment_id AND e.tenant_id = r.tenant_id
                LEFT JOIN sites s ON s.id = r.site_id AND s.tenant_id = r.tenant_id
                WHERE r.tenant_id = :t AND r.deleted_at IS NULL AND r.status <> 'closed'
                """ + filtro + " ORDER BY (r.kind = 'fault') DESC, r.created_at DESC LIMIT 5", p,
                (rs, i) -> new SegnalazioneAperta(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getTimestamp(7).toInstant()));
        return new Segnalazioni(conteggi[0], conteggi[1], ultime);
    }

    // ---------------------------------------------------------------- Semaforo cantieri

    private record RigaSemaforo(UUID id, String code, String name, String status, int progress, LocalDate endDate,
                                BigDecimal bidCost, BigDecimal costsManual, String thresholds) {
    }

    /**
     * Semaforo dei cantieri (voce 1.8e, scelta di Alex del 19/12/2026): i costi sono i costi industriali della
     * Contabilità (1.17a), lo stesso totale della pagina Costi industriali, senza spese generali né utile; un cantiere
     * che non ha ancora costi registrati usa il costo scritto a mano nella scheda. Eccezione all'ADR 0048 (query
     * proprie): il totale dei costi industriali somma cinque fonti con regole proprie (ditte pagate a SAL, noleggi a
     * giorni lavorativi…), e rifarlo qui lo farebbe divergere dalla pagina della Contabilità.
     */
    @Transactional(readOnly = true)
    public StatoCantieri statoCantieri(String utente, boolean vedeCosti) {
        UUID tenantId = ContestoTenant.require();
        LocalDate oggi = oggi();
        MapSqlParameterSource p = base(tenantId);
        List<RigaSemaforo> righe = jdbc.query("""
                SELECT s.id, s.code, s.name, s.status, s.progress, s.end_date, s.bid_cost, s.costs_manual,
                       CAST(s.thresholds AS text)
                FROM sites s WHERE s.tenant_id = :t AND s.deleted_at IS NULL AND s.status <> 'closed'
                """ + siti("s.id", ambito(tenantId, utente), p) + " ORDER BY s.name LIMIT 100", p, (rs, i) ->
                new RigaSemaforo(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getInt(5), rs.getObject(6, LocalDate.class), rs.getBigDecimal(7), rs.getBigDecimal(8),
                        rs.getString(9)));
        int daContabilita = 0;
        List<StatoCantiere> cantieri = new ArrayList<>();
        for (RigaSemaforo r : righe) {
            BigDecimal industriali = costiIndustriali.calcola(r.id(), null, null, utente).total();
            boolean contabili = industriali != null && industriali.signum() > 0;
            if (contabili) {
                daContabilita++;
            }
            BigDecimal costi = contabili ? industriali : r.costsManual();
            SemaforoCantiere.Esito e = SemaforoCantiere.calcola(r.status(), r.bidCost(), costi, r.progress(),
                    r.endDate(), soglie(r.thresholds()), oggi);
            cantieri.add(new StatoCantiere(r.id(), r.code(), r.name(), r.status(), r.progress(), r.endDate(),
                    e.giorniRitardo(), vedeCosti ? e.costi() : null, e.tempi(), e.complessivo(),
                    vedeCosti ? e.scostamentoCosti() : null, vedeCosti ? soldi(r.bidCost()) : null,
                    vedeCosti ? soldi(costi) : null, vedeCosti ? (contabili ? "industrial" : "manual") : null));
        }
        return new StatoCantieri(fonte(daContabilita, cantieri.size(), "industrial"), cantieri);
    }

    /** Fonte di un elenco: tutta dalla Contabilità, tutta a mano, o mista (alcuni cantieri sì e altri no). */
    private static String fonte(int daContabilita, int totale, String contabile) {
        return daContabilita == 0 ? "manual" : daContabilita == totale ? contabile : "mixed";
    }

    private Map<String, Object> soglie(String testo) {
        try {
            return testo == null ? Map.of() : json.readValue(testo, new TypeReference<Map<String, Object>>() { });
        } catch (Exception e) {
            return Map.of();
        }
    }

    // ---------------------------------------------------------------- Numeri

    @Transactional(readOnly = true)
    public Numeri numeri(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambito(tenantId, utente);
        MapSqlParameterSource p = base(tenantId);
        p.addValue("oggi", oggi());
        // Fatturato = fatture emesse della Contabilità attiva, senza IVA; incassato e scaduto sulle stesse fatture
        // (voce 1.8e, scelte di Alex del 19/12/2026). Un cantiere senza fatture registrate usa il fatturato a mano.
        List<NumeriCantiere> cantieri = jdbc.query("""
                SELECT s.id, s.code, s.name, s.amount, s.invoiced_manual, s.progress,
                       f.n, f.fatturato, f.incassato, f.scaduto
                FROM sites s
                LEFT JOIN (SELECT site_id, count(*) AS n, sum(amount) AS fatturato,
                                  sum(amount) FILTER (WHERE collected) AS incassato,
                                  sum(amount) FILTER (WHERE NOT collected AND due_date < :oggi) AS scaduto
                           FROM active_documents
                           WHERE tenant_id = :t AND kind = 'invoice' AND deleted_at IS NULL
                           GROUP BY site_id) f ON f.site_id = s.id
                WHERE s.tenant_id = :t AND s.deleted_at IS NULL AND s.status IN ('running', 'suspended')
                """ + siti("s.id", ambito, p) + " ORDER BY s.amount DESC, s.name", p, (rs, i) -> {
            BigDecimal importo = soldi(rs.getBigDecimal(4));
            boolean contabile = rs.getInt(7) > 0;
            BigDecimal fatturato = soldi(contabile ? rs.getBigDecimal(8) : rs.getBigDecimal(5));
            BigDecimal incassato = contabile ? soldi(rs.getBigDecimal(9)) : null;
            return new NumeriCantiere(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), importo,
                    fatturato, importo.subtract(fatturato), rs.getInt(6), incassato,
                    contabile ? soldi(rs.getBigDecimal(10)) : null, contabile ? "accounting" : "manual");
        });
        BigDecimal importo = BigDecimal.ZERO;
        BigDecimal fatturato = BigDecimal.ZERO;
        BigDecimal fatturatoContabile = BigDecimal.ZERO;
        BigDecimal incassato = BigDecimal.ZERO;
        BigDecimal scaduto = BigDecimal.ZERO;
        int daContabilita = 0;
        BigDecimal pesato = BigDecimal.ZERO;
        int sommaAvanzamenti = 0;
        for (NumeriCantiere c : cantieri) {
            importo = importo.add(c.amount());
            fatturato = fatturato.add(c.invoiced());
            if (c.collected() != null) {
                daContabilita++;
                fatturatoContabile = fatturatoContabile.add(c.invoiced());
                incassato = incassato.add(c.collected());
                scaduto = scaduto.add(c.overdue());
            }
            pesato = pesato.add(c.amount().multiply(BigDecimal.valueOf(c.progress())));
            sommaAvanzamenti += c.progress();
        }
        // Avanzamento pesato sugli importi; se gli importi mancano, la media semplice.
        int avanzamento = importo.signum() > 0 ? pesato.divide(importo, 0, RoundingMode.HALF_UP).intValue()
                : cantieri.isEmpty() ? 0 : Math.round((float) sommaAvanzamenti / cantieri.size());
        Presenze presenze = presenze(tenantId, ambito, oggi());
        // Incassato e da incassare solo sulle fatture registrate: il fatturato a mano non dice cosa è entrato.
        return new Numeri(soldi(importo), soldi(fatturato), soldi(importo.subtract(fatturato)), avanzamento,
                presenze.peopleToday(), presenze.weeks(), fonte(daContabilita, cantieri.size(), "accounting"), cantieri,
                daContabilita > 0 ? soldi(incassato) : null,
                daContabilita > 0 ? soldi(fatturatoContabile.subtract(incassato)) : null,
                daContabilita > 0 ? soldi(scaduto) : null);
    }

    // ---------------------------------------------------------------- Costi operativi

    private static final List<String> CATEGORIE = List.of("personale", "subappalti", "materiali", "noleggi");

    @Transactional(readOnly = true)
    public CostiOperativi costiOperativi(String utente, LocalDate from, LocalDate to) {
        UUID tenantId = ContestoTenant.require();
        LocalDate oggi = oggi();
        LocalDate a = to != null ? to : oggi;
        LocalDate da = from != null ? from : a.withDayOfYear(1);
        if (da.isAfter(a) || ChronoUnit.DAYS.between(da, a) > MAX_GIORNI_PERIODO) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Periodo non valido: «dal» non dopo «al», al massimo un anno");
        }
        YearMonth ultimoMese = YearMonth.from(a);
        YearMonth primoMese = ultimoMese.minusMonths(MESI_ANDAMENTO - 1L);
        LocalDate inizio = da.isBefore(primoMese.atDay(1)) ? da : primoMese.atDay(1);

        AmbitoRisorse ambito = ambito(tenantId, utente);
        Accumulo acc = new Accumulo(da, a, primoMese, ultimoMese);

        MapSqlParameterSource p = base(tenantId).addValue("da", inizio).addValue("a", a);
        String filtroOre = siti("h.site_id", ambito, p);
        // Personale della ditta e subappalto/cottimo: ore (del capocantiere, se le ha corrette) × costo orario.
        jdbc.query("""
                SELECT h.site_id, h.work_date, w.kind, sum(%s * w.hourly_cost)
                FROM work_hours h JOIN workers w ON w.id = h.worker_id AND w.tenant_id = h.tenant_id
                WHERE h.tenant_id = :t AND h.deleted_at IS NULL AND h.work_date BETWEEN :da AND :a
                """.formatted(ORE) + filtroOre + " GROUP BY 1, 2, 3", p, rs -> {
            acc.aggiungi(rs.getObject(1, UUID.class), rs.getObject(2, LocalDate.class),
                    "company".equals(rs.getString(3)) ? "personale" : "subappalti", rs.getBigDecimal(4));
        });
        // Materiali: carichi dai DDT confermati, al prezzo della bolla o, se manca, al costo dell'elenco materiali.
        jdbc.query("""
                SELECT m.site_id, m.movement_date, sum(m.quantity * COALESCE(m.unit_price, mt.unit_cost, 0))
                FROM material_movements m JOIN materials mt ON mt.id = m.material_id AND mt.tenant_id = m.tenant_id
                WHERE m.tenant_id = :t AND m.deleted_at IS NULL AND m.kind = 'in' AND m.movement_date BETWEEN :da AND :a
                """ + siti("m.site_id", ambito, p) + " GROUP BY 1, 2", p, rs -> {
            acc.aggiungi(rs.getObject(1, UUID.class), rs.getObject(2, LocalDate.class), "materiali",
                    rs.getBigDecimal(3));
        });
        // Acquisti di attrezzature sul cantiere, alla data d'acquisto.
        jdbc.query("""
                SELECT e.site_id, e.purchase_date, e.purchase_price FROM equipment e
                WHERE e.tenant_id = :t AND e.deleted_at IS NULL AND e.origin = 'purchased'
                  AND e.purchase_price IS NOT NULL AND e.purchase_date BETWEEN :da AND :a
                """ + siti("e.site_id", ambito, p), p, rs -> {
            acc.aggiungi(rs.getObject(1, UUID.class), rs.getObject(2, LocalDate.class), "noleggi",
                    rs.getBigDecimal(3));
        });
        // Noleggi maturati (voce 1.16f): tariffa riportata al giorno lavorativo del calendario del cantiere, per ogni
        // giorno lavorativo del noleggio nel periodo, fino alla restituzione, alla fine prevista se è già passata,
        // altrimenti a oggi (come la pagina Noleggi).
        record Noleggio(UUID cantiere, LocalDate dal, LocalDate al, BigDecimal tariffa, String unita) {
        }
        List<Noleggio> noleggi = new ArrayList<>();
        jdbc.query("""
                SELECT e.site_id, e.rental_from, e.rental_to, e.returned_on, e.rental_rate, e.rental_rate_unit
                FROM equipment e
                WHERE e.tenant_id = :t AND e.deleted_at IS NULL AND e.origin = 'rented' AND e.rental_rate IS NOT NULL
                  AND e.rental_from IS NOT NULL AND e.rental_from <= :a
                """ + siti("e.site_id", ambito, p), p, rs -> {
            LocalDate inizioNoleggio = rs.getObject(2, LocalDate.class);
            LocalDate previsto = rs.getObject(3, LocalDate.class);
            LocalDate reso = rs.getObject(4, LocalDate.class);
            LocalDate fine = reso != null ? reso : previsto != null && previsto.isBefore(oggi) ? previsto : oggi;
            noleggi.add(new Noleggio(rs.getObject(1, UUID.class),
                    inizioNoleggio.isBefore(inizio) ? inizio : inizioNoleggio, fine.isAfter(a) ? a : fine,
                    rs.getBigDecimal(5), rs.getString(6)));
        });
        Map<UUID, CalendarioLavorativo> perCantiere = calendari.perCantieri(tenantId,
                noleggi.stream().map(Noleggio::cantiere).toList());
        for (Noleggio n : noleggi) {
            CalendarioLavorativo cal = perCantiere.getOrDefault(n.cantiere(), CalendarioLavorativo.PREDEFINITO);
            acc.aggiungiPeriodo(n.cantiere(), n.dal(), n.al(),
                    (dal, al) -> CostoNoleggio.costo(n.tariffa(), n.unita(), dal, al, cal));
        }

        Map<UUID, String[]> nomi = new HashMap<>();
        if (!acc.perCantiere.isEmpty()) {
            jdbc.query("SELECT id, code, name FROM sites WHERE tenant_id = :t AND id IN (:id)",
                    base(tenantId).addValue("id", acc.perCantiere.keySet()),
                    rs -> {
                        nomi.put(rs.getObject(1, UUID.class), new String[] { rs.getString(2), rs.getString(3) });
                    });
        }
        List<CostiCantiere> cantieri = new ArrayList<>();
        acc.perCantiere.forEach((id, v) -> {
            String[] n = nomi.getOrDefault(id, new String[] { "", "" });
            cantieri.add(new CostiCantiere(id, n[0], n[1], soldi(v[0]), soldi(v[1]), soldi(v[2]), soldi(v[3]),
                    soldi(v[0].add(v[1]).add(v[2]).add(v[3]))));
        });
        cantieri.sort((x, y) -> y.total().compareTo(x.total()));

        List<Mese> mesi = new ArrayList<>();
        acc.perMese.forEach((mese, v) -> mesi.add(new Mese(mese.toString(), soldi(v[0]), soldi(v[1]), soldi(v[2]),
                soldi(v[3]), soldi(v[0].add(v[1]).add(v[2]).add(v[3])))));

        List<Categoria> categorie = List.of(
                new Categoria("personale", "Personale della ditta", true, soldi(acc.totali[0]), null),
                new Categoria("subappalti", "Subappalto e cottimo", true, soldi(acc.totali[1]),
                        "I SAL dei subappaltatori arrivano con la Contabilità (1.17b)"),
                new Categoria("materiali", "Materiali dai DDT", true, soldi(acc.totali[2]), null),
                new Categoria("noleggi", "Noleggi e acquisti", true, soldi(acc.totali[3]), null),
                new Categoria("mezzi", "Mezzi di proprietà", false, null,
                        "In arrivo con Ore attrezzature (1.16c) e Registro gasolio (1.16d)"),
                new Categoria("vari", "Costi vari", false, null, "In arrivo con i costi industriali (1.17a)"));
        BigDecimal totale = acc.totali[0].add(acc.totali[1]).add(acc.totali[2]).add(acc.totali[3]);
        return new CostiOperativi(da, a, soldi(totale), categorie, mesi, cantieri);
    }

    /** Somme dei costi per categoria: nel periodo (totali e per cantiere) e per mese (andamento). */
    private static final class Accumulo {
        final LocalDate da;
        final LocalDate a;
        final BigDecimal[] totali = zeri();
        final Map<UUID, BigDecimal[]> perCantiere = new LinkedHashMap<>();
        final Map<YearMonth, BigDecimal[]> perMese = new LinkedHashMap<>();

        Accumulo(LocalDate da, LocalDate a, YearMonth primo, YearMonth ultimo) {
            this.da = da;
            this.a = a;
            for (YearMonth m = primo; !m.isAfter(ultimo); m = m.plusMonths(1)) {
                perMese.put(m, zeri());
            }
        }

        void aggiungi(UUID cantiere, LocalDate data, String categoria, BigDecimal valore) {
            if (valore == null || valore.signum() == 0) {
                return;
            }
            int c = CATEGORIE.indexOf(categoria);
            BigDecimal[] mese = perMese.get(YearMonth.from(data));
            if (mese != null) {
                mese[c] = mese[c].add(valore);
            }
            if (!data.isBefore(da) && !data.isAfter(a)) {
                totali[c] = totali[c].add(valore);
                BigDecimal[] s = perCantiere.computeIfAbsent(cantiere, k -> zeri());
                s[c] = s[c].add(valore);
            }
        }

        /** Un costo che matura da {@code dal} ad {@code al} (inclusi), ripartito per mese. */
        void aggiungiPeriodo(UUID cantiere, LocalDate dal, LocalDate al,
                             BiFunction<LocalDate, LocalDate, BigDecimal> costo) {
            for (LocalDate inizioMese = dal; !inizioMese.isAfter(al);
                 inizioMese = inizioMese.with(TemporalAdjusters.firstDayOfNextMonth())) {
                LocalDate fineMese = inizioMese.with(TemporalAdjusters.lastDayOfMonth());
                LocalDate fine = fineMese.isAfter(al) ? al : fineMese;
                // Nel mese: la parte dentro il periodo va nei totali, tutto il mese nell'andamento.
                BigDecimal[] mese = perMese.get(YearMonth.from(inizioMese));
                if (mese != null) {
                    mese[3] = mese[3].add(costo.apply(inizioMese, fine));
                }
                LocalDate dentroDa = inizioMese.isBefore(da) ? da : inizioMese;
                LocalDate dentroA = fine.isAfter(a) ? a : fine;
                if (!dentroDa.isAfter(dentroA)) {
                    BigDecimal valore = costo.apply(dentroDa, dentroA);
                    totali[3] = totali[3].add(valore);
                    BigDecimal[] s = perCantiere.computeIfAbsent(cantiere, k -> zeri());
                    s[3] = s[3].add(valore);
                }
            }
        }

        private static BigDecimal[] zeri() {
            return new BigDecimal[] { BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO };
        }
    }

    // ---------------------------------------------------------------- utilità

    private AmbitoRisorse ambito(UUID tenantId, String utente) {
        return ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
    }

    private static MapSqlParameterSource base(UUID tenantId) {
        return new MapSqlParameterSource("t", tenantId);
    }

    /** Filtro dell'ambito su una colonna di cantiere: niente con «tutti», nessuna riga con l'insieme vuoto. */
    static String siti(String colonna, AmbitoRisorse ambito, MapSqlParameterSource p) {
        if (ambito instanceof AmbitoRisorse.Insieme(Set<UUID> id)) {
            if (id.isEmpty()) {
                return " AND false";
            }
            p.addValue("siti", id);
            return " AND " + colonna + " IN (:siti)";
        }
        return "";
    }

    /** Come {@link #siti}, ma tiene anche le righe senza cantiere (segnalazioni sul parco in sede). */
    static String sitiOSenza(String colonna, AmbitoRisorse ambito, MapSqlParameterSource p) {
        if (ambito instanceof AmbitoRisorse.Insieme(Set<UUID> id)) {
            if (id.isEmpty()) {
                return " AND " + colonna + " IS NULL";
            }
            p.addValue("siti", id);
            return " AND (" + colonna + " IS NULL OR " + colonna + " IN (:siti))";
        }
        return "";
    }

    private int conta(String sql, MapSqlParameterSource p) {
        Integer n = jdbc.queryForObject(sql, p, Integer.class);
        return n == null ? 0 : n;
    }

    private static boolean feriale(LocalDate giorno) {
        return giorno.getDayOfWeek() != DayOfWeek.SATURDAY && giorno.getDayOfWeek() != DayOfWeek.SUNDAY;
    }

    private static String arrayJson(UUID id) {
        return "[\"" + id + "\"]";
    }

    static BigDecimal soldi(BigDecimal v) {
        return (v == null ? BigDecimal.ZERO : v).setScale(2, RoundingMode.HALF_UP);
    }
}
