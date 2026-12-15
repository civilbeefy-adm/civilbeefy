package it.civilbeefy.api.dashboard;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.dashboard.DashboardDtos.ClienteDto;
import it.civilbeefy.api.dashboard.DashboardDtos.ConfrontoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.CostoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.CostoInput;
import it.civilbeefy.api.dashboard.DashboardDtos.DashboardDto;
import it.civilbeefy.api.dashboard.DashboardDtos.MeseDto;
import it.civilbeefy.api.dashboard.DashboardDtos.PeriodoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.RitardoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.ScadenzaContrattoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.ScadenzaLicenzaDto;
import it.civilbeefy.api.economia.EconomiaService;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.piattaforma.AmministratorePiattaforma;
import it.civilbeefy.api.piattaforma.PiattaformaException;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Dashboard clienti (voce 1.4): indicatori calcolati al volo e costi inseriti a mano.
 *
 * <p>Tutti gli accessi al database avvengono con {@code app.worker = 'platform-admin'}: la RLS di
 * {@code platform_costs} e delle tabelle economiche (voce 1.5) li consente solo alla piattaforma. I tenant demo
 * non contano mai. Ricavi e margine sono netti di IVA; i ritardi sono lordi, come nella pagina Pagamenti.
 * Ogni modifica e ogni esportazione scrive in {@code platform_audit}.
 */
@Service
public class DashboardService {

    private static final String WORKER = "platform-admin";
    private static final int GIORNI_SCADENZA_LICENZE = 90;
    private static final int GIORNI_SCADENZA_CONTRATTI = 90;
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    /** Esclude scadenze e incassi dei tenant demo; quelli delle aziende eliminate restano (ADR 0033). */
    private static final String NON_DEMO = " AND NOT EXISTS (SELECT 1 FROM tenants x WHERE x.id = d.tenant_id"
            + " AND x.kind <> 'customer')";
    /** Incasso netto: scorporo dell'IVA con l'aliquota della scadenza (gli storni sono negativi). */
    private static final String INCASSO_NETTO = "round(r.amount * 100 / (100 + d.vat_rate), 2)";
    private static final int MIN_ANNO = 2000;
    private static final int MAX_ANNO = 2100;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final AmministrazioneIdentita identity;
    private final ObjectMapper json;
    private final EconomiaService economia;
    private final Clock clock;

    public DashboardService(JdbcTemplate jdbc, TransactionTemplate tx, AmministrazioneIdentita identity,
                            ObjectMapper json, EconomiaService economia, Clock clock) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.identity = identity;
        this.json = json;
        this.economia = economia;
        this.clock = clock;
    }

    // --- Periodo ----------------------------------------------------------------------------------

    /** {@code n}: mese 1-12 o trimestre 1-4; ignorato per l'anno. */
    static PeriodoDto period(String type, int year, int n) {
        checkYear(year);
        LocalDate from;
        LocalDate to;
        switch (type) {
            case "month" -> {
                requireRange(n, 1, 12);
                from = LocalDate.of(year, n, 1);
                to = from.plusMonths(1);
            }
            case "quarter" -> {
                requireRange(n, 1, 4);
                from = LocalDate.of(year, (n - 1) * 3 + 1, 1);
                to = from.plusMonths(3);
            }
            case "year" -> {
                from = LocalDate.of(year, 1, 1);
                to = from.plusYears(1);
            }
            default -> throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Periodo non valido: " + type);
        }
        return new PeriodoDto(type, from, to, from.minusYears(1), to.minusYears(1));
    }

    /** Stesso intervallo accettato dalla pagina: fuori da qui {@code LocalDate} o PostgreSQL darebbero un 500. */
    private static void checkYear(int year) {
        requireRange(year, MIN_ANNO, MAX_ANNO);
    }

    private static void requireRange(int n, int min, int max) {
        if (n < min || n > max) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Valore non valido: " + n);
        }
    }

    // --- Costi ------------------------------------------------------------------------------------

    public PaginaDto<CostoDto> listCosts(int page, int size, LocalDate from, LocalDate to, String category,
                                         UUID tenantId, String q) {
        int pageSize = Math.max(1, Math.min(size, 200));
        int pageIndex = Math.max(0, page);
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = filtri(where, from, to, category, tenantId, q);
        String fromSql = " FROM platform_costs c LEFT JOIN tenants t ON t.id = c.tenant_id";
        return asPlatform(() -> {
            Long total = jdbc.queryForObject("SELECT count(*)" + fromSql + where, Long.class, args.toArray());
            List<Object> rowArgs = new ArrayList<>(args);
            rowArgs.add(pageSize);
            rowArgs.add((long) pageIndex * pageSize);
            List<CostoDto> rows = jdbc.query("""
                    SELECT c.id, c.incurred_on, c.amount_eur, c.category, c.description, c.tenant_id,
                           t.name AS tenant_name, c.updated_at
                    """ + fromSql + where + " ORDER BY c.incurred_on DESC, c.id LIMIT ? OFFSET ?", this::mapCost,
                    rowArgs.toArray());
            long count = total == null ? 0 : total;
            return new PaginaDto<>(rows, pageIndex, pageSize, count, (int) ((count + pageSize - 1) / pageSize));
        });
    }

    /** Tutte le voci del periodo, per l'esportazione. */
    private List<CostoDto> costsOf(LocalDate from, LocalDate to) {
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = filtri(where, from, to, null, null, null);
        return jdbc.query("""
                SELECT c.id, c.incurred_on, c.amount_eur, c.category, c.description, c.tenant_id,
                       t.name AS tenant_name, c.updated_at
                FROM platform_costs c LEFT JOIN tenants t ON t.id = c.tenant_id
                """ + where + " ORDER BY c.incurred_on, c.id", this::mapCost, args.toArray());
    }

    private List<Object> filtri(StringBuilder where, LocalDate from, LocalDate to, String category, UUID tenantId,
                                String q) {
        List<Object> args = new ArrayList<>();
        if (from != null) {
            where.append(" AND c.incurred_on >= ?");
            args.add(from);
        }
        if (to != null) {
            where.append(" AND c.incurred_on < ?");
            args.add(to);
        }
        if (category != null && !category.isBlank()) {
            where.append(" AND c.category = ?");
            args.add(category.trim());
        }
        if (tenantId != null) {
            where.append(" AND c.tenant_id = ?");
            args.add(tenantId);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (c.description ILIKE ? OR c.category ILIKE ?)");
            String like = "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            args.add(like);
            args.add(like);
        }
        return args;
    }

    private CostoDto mapCost(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        return new CostoDto(rs.getObject("id", UUID.class), rs.getObject("incurred_on", LocalDate.class),
                rs.getBigDecimal("amount_eur"), rs.getString("category"), rs.getString("description"),
                rs.getObject("tenant_id", UUID.class), rs.getString("tenant_name"),
                rs.getTimestamp("updated_at").toInstant());
    }

    /** Upsert idempotente: lo stesso corpo ripetuto lascia lo stesso stato. */
    public CostoDto saveCost(UUID id, CostoInput input, AmministratorePiattaforma admin) {
        checkYear(input.incurredOn().getYear());
        return asPlatform(() -> {
            if (input.tenantId() != null) {
                Integer found = jdbc.queryForObject("SELECT count(*) FROM tenants WHERE id = ?", Integer.class,
                        input.tenantId());
                if (found == null || found == 0) {
                    throw new PiattaformaException(HttpStatus.NOT_FOUND, "Azienda non trovata");
                }
            }
            jdbc.update("""
                    INSERT INTO platform_costs (id, incurred_on, amount_eur, category, description, tenant_id,
                                                created_by, updated_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET incurred_on = EXCLUDED.incurred_on,
                        amount_eur = EXCLUDED.amount_eur, category = EXCLUDED.category,
                        description = EXCLUDED.description, tenant_id = EXCLUDED.tenant_id,
                        updated_at = now(), updated_by = EXCLUDED.updated_by
                    """, id, input.incurredOn(), input.amountEur(), input.category().trim(), input.description(),
                    input.tenantId(), admin.id(), admin.id());
            Map<String, Object> details = new LinkedHashMap<>();
            details.put("costId", id);
            details.put("amountEur", input.amountEur());
            details.put("category", input.category().trim());
            audit(input.tenantId(), admin, "cost.save", details);
            return jdbc.query("""
                    SELECT c.id, c.incurred_on, c.amount_eur, c.category, c.description, c.tenant_id,
                           t.name AS tenant_name, c.updated_at
                    FROM platform_costs c LEFT JOIN tenants t ON t.id = c.tenant_id WHERE c.id = ?
                    """, this::mapCost, id).get(0);
        });
    }

    /** Idempotente: eliminare una voce già eliminata non è un errore. */
    public void deleteCost(UUID id, AmministratorePiattaforma admin) {
        asPlatform(() -> {
            List<UUID> tenant = jdbc.query("SELECT tenant_id FROM platform_costs WHERE id = ?",
                    (rs, i) -> rs.getObject("tenant_id", UUID.class), id);
            if (!tenant.isEmpty() && jdbc.update("DELETE FROM platform_costs WHERE id = ?", id) > 0) {
                audit(tenant.get(0), admin, "cost.delete", Map.of("costId", id));
            }
            return null;
        });
    }

    // --- Dashboard --------------------------------------------------------------------------------

    public DashboardDto dashboard(String type, int year, int n) {
        PeriodoDto p = period(type, year, n);
        LocalDate today = LocalDate.now(clock.withZone(FUSO));
        Dati d = asPlatform(() -> leggi(p, today));
        // Utenti esistenti: letti dal provider di identità, in parallelo come nell'elenco aziende.
        List<ClienteDto> clients = d.clients().parallelStream()
                .map(c -> c.withUsedUsers(usedUsers(c.tenantId())))
                .toList();
        long purchased = clients.stream().filter(c -> "active".equals(c.status()) && c.maxUsers() != null)
                .mapToLong(ClienteDto::maxUsers).sum();
        long used = clients.stream().filter(c -> "active".equals(c.status()) && c.usedUsers() > 0)
                .mapToLong(ClienteDto::usedUsers).sum();
        BigDecimal mrr = clients.stream().filter(c -> "active".equals(c.status()) && c.monthlyFee() != null)
                .map(ClienteDto::monthlyFee).reduce(BigDecimal.ZERO, BigDecimal::add);
        return new DashboardDto(p, d.byStatus(), new ConfrontoDto(BigDecimal.valueOf(d.newNow()),
                BigDecimal.valueOf(d.newPrev())), new ConfrontoDto(BigDecimal.valueOf(d.lostNow()),
                BigDecimal.valueOf(d.lostPrev())), purchased, used, new ConfrontoDto(d.costsNow(), d.costsPrev()),
                d.expected(), d.collected(), new ConfrontoDto(d.collected().current().subtract(d.costsNow()),
                        d.collected().previous().subtract(d.costsPrev())), mrr,
                d.general(), d.attributed(), d.byCategory(), d.byMonth(), d.expiring(), d.contracts(), d.overdue(),
                clients);
    }

    private record Dati(Map<String, Long> byStatus, long newNow, long newPrev, long lostNow, long lostPrev,
                        BigDecimal costsNow, BigDecimal costsPrev, ConfrontoDto expected, ConfrontoDto collected,
                        BigDecimal general, BigDecimal attributed,
                        Map<String, BigDecimal> byCategory, List<MeseDto> byMonth,
                        List<ScadenzaLicenzaDto> expiring, List<ScadenzaContrattoDto> contracts,
                        List<RitardoDto> overdue, List<ClienteDto> clients) {
    }

    private Dati leggi(PeriodoDto p, LocalDate today) {
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (String s : List.of("active", "suspended", "expired", "archived")) {
            byStatus.put(s, 0L);
        }
        jdbc.query("SELECT status, count(*) AS n FROM tenants WHERE kind = 'customer' GROUP BY status",
                rs -> {
                    byStatus.put(rs.getString("status"), rs.getLong("n"));
                });
        long newNow = count("SELECT count(*) FROM tenants WHERE kind = 'customer' AND created_at >= ? AND created_at < ?",
                p.from(), p.to());
        long newPrev = count("SELECT count(*) FROM tenants WHERE kind = 'customer' AND created_at >= ? AND created_at < ?",
                p.previousFrom(), p.previousTo());
        String lost = """
                SELECT count(DISTINCT a.tenant_id) FROM platform_audit a JOIN tenants t ON t.id = a.tenant_id
                WHERE a.action = 'tenant.archive' AND t.kind = 'customer' AND a.created_at >= ? AND a.created_at < ?
                """;
        long lostNow = count(lost, p.from(), p.to());
        long lostPrev = count(lost, p.previousFrom(), p.previousTo());

        BigDecimal costsNow = sum(p.from(), p.to(), null);
        BigDecimal costsPrev = sum(p.previousFrom(), p.previousTo(), null);
        BigDecimal general = sum(p.from(), p.to(), "c.tenant_id IS NULL");
        BigDecimal attributed = costsNow.subtract(general);

        String expectedSql = "SELECT coalesce(sum(d.amount_net), 0) FROM tenant_payment_dues d"
                + " WHERE d.status = 'open' AND d.period_month >= ? AND d.period_month < ?" + NON_DEMO;
        String collectedSql = "SELECT coalesce(sum(" + INCASSO_NETTO + "), 0) FROM tenant_payment_receipts r"
                + " JOIN tenant_payment_dues d ON d.id = r.due_id"
                + " WHERE r.received_on >= ? AND r.received_on < ?" + NON_DEMO;
        ConfrontoDto expected = new ConfrontoDto(amount(expectedSql, p.from(), p.to()),
                amount(expectedSql, p.previousFrom(), p.previousTo()));
        ConfrontoDto collected = new ConfrontoDto(amount(collectedSql, p.from(), p.to()),
                amount(collectedSql, p.previousFrom(), p.previousTo()));

        Map<String, BigDecimal> byCategory = new LinkedHashMap<>();
        jdbc.query("""
                SELECT category, sum(amount_eur) AS total FROM platform_costs
                WHERE incurred_on >= ? AND incurred_on < ? GROUP BY category ORDER BY total DESC, category
                """, rs -> {
            byCategory.put(rs.getString("category"), rs.getBigDecimal("total"));
        }, p.from(), p.to());

        List<MeseDto> byMonth = perMese(p);

        List<ScadenzaLicenzaDto> expiring = jdbc.query("""
                SELECT t.id, t.name, l.valid_until FROM tenants t
                JOIN LATERAL (SELECT valid_until FROM licenses WHERE tenant_id = t.id
                              ORDER BY valid_from DESC LIMIT 1) l ON true
                WHERE t.kind = 'customer' AND t.status = 'active' AND l.valid_until IS NOT NULL
                  AND l.valid_until < now() + make_interval(days => ?)
                ORDER BY l.valid_until
                """, (rs, i) -> new ScadenzaLicenzaDto(rs.getObject("id", UUID.class), rs.getString("name"),
                rs.getTimestamp("valid_until").toInstant()), GIORNI_SCADENZA_LICENZE);

        // Contratti già scaduti esclusi: restano solo quelli che finiscono da oggi in avanti.
        List<ScadenzaContrattoDto> contracts = jdbc.query("""
                SELECT t.id, t.name, c.title, c.ends_on FROM tenant_contracts c JOIN tenants t ON t.id = c.tenant_id
                WHERE t.kind = 'customer' AND t.status <> 'archived' AND c.ends_on >= ? AND c.ends_on <= ?
                ORDER BY c.ends_on, lower(t.name)
                """, (rs, i) -> new ScadenzaContrattoDto(rs.getObject("id", UUID.class), rs.getString("name"),
                rs.getString("title"), rs.getObject("ends_on", LocalDate.class)),
                today, today.plusDays(GIORNI_SCADENZA_CONTRATTI));

        Map<UUID, String> names = nomi();
        Map<UUID, BigDecimal> overdueByTenant = new HashMap<>();
        List<RitardoDto> overdue = new ArrayList<>();
        for (EconomiaService.Arretrato a : economia.arretrati(today)) {
            if (names.containsKey(a.tenantId())) {
                overdueByTenant.put(a.tenantId(), a.amount());
                overdue.add(new RitardoDto(a.tenantId(), names.get(a.tenantId()), a.oldestDueOn(), a.amount()));
            }
        }

        Map<UUID, BigDecimal> collectedByTenant = new HashMap<>();
        jdbc.query("SELECT d.tenant_id, sum(" + INCASSO_NETTO + ") AS collected FROM tenant_payment_receipts r"
                + " JOIN tenant_payment_dues d ON d.id = r.due_id WHERE r.received_on >= ? AND r.received_on < ?"
                + " GROUP BY d.tenant_id", rs -> {
            collectedByTenant.put(rs.getObject("tenant_id", UUID.class), rs.getBigDecimal("collected"));
        }, p.from(), p.to());

        List<ClienteDto> clients = jdbc.query("""
                SELECT t.id, t.name, t.status, l.max_users, l.valid_until, k.ends_on,
                       coalesce((SELECT sum(c.amount_eur) FROM platform_costs c
                                 WHERE c.tenant_id = t.id AND c.incurred_on >= ? AND c.incurred_on < ?), 0) AS costs
                FROM tenants t
                LEFT JOIN LATERAL (SELECT max_users, valid_until FROM licenses WHERE tenant_id = t.id
                                   ORDER BY valid_from DESC LIMIT 1) l ON true
                LEFT JOIN LATERAL (SELECT ends_on FROM tenant_contracts WHERE tenant_id = t.id
                                   ORDER BY signed_on DESC NULLS LAST, created_at DESC LIMIT 1) k ON true
                WHERE t.kind = 'customer' AND t.status <> 'archived'
                ORDER BY lower(t.name), t.id
                """, (rs, i) -> {
            UUID id = rs.getObject("id", UUID.class);
            Integer maxUsers = (Integer) rs.getObject("max_users");
            BigDecimal costs = rs.getBigDecimal("costs");
            BigDecimal paid = collectedByTenant.getOrDefault(id, BigDecimal.ZERO);
            BigDecimal fee = maxUsers == null ? null : economia.vigente(id, today)
                    .map(c -> EconomiaService.quota(c, maxUsers, today)).orElse(null);
            return new ClienteDto(id, rs.getString("name"), rs.getString("status"), maxUsers, 0,
                    rs.getTimestamp("valid_until") == null ? null : rs.getTimestamp("valid_until").toInstant(),
                    costs, fee, paid, overdueByTenant.getOrDefault(id, BigDecimal.ZERO), paid.subtract(costs),
                    rs.getObject("ends_on", LocalDate.class));
        }, p.from(), p.to());

        return new Dati(byStatus, newNow, newPrev, lostNow, lostPrev, costsNow, costsPrev, expected, collected,
                general, attributed, byCategory, byMonth, expiring, contracts, overdue, clients);
    }

    /** Costi, ricavi attesi e incassati di ogni mese del periodo (zero dove non c'è nulla). */
    private List<MeseDto> perMese(PeriodoDto p) {
        Map<String, BigDecimal[]> months = new LinkedHashMap<>();
        for (YearMonth m = YearMonth.from(p.from()); m.isBefore(YearMonth.from(p.to())); m = m.plusMonths(1)) {
            months.put(m.toString(), new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO});
        }
        String[] sql = {
            "SELECT to_char(incurred_on, 'YYYY-MM') AS month, sum(amount_eur) AS total FROM platform_costs"
                    + " WHERE incurred_on >= ? AND incurred_on < ? GROUP BY 1",
            "SELECT to_char(d.period_month, 'YYYY-MM') AS month, sum(d.amount_net) AS total FROM tenant_payment_dues d"
                    + " WHERE d.status = 'open' AND d.period_month >= ? AND d.period_month < ?" + NON_DEMO + " GROUP BY 1",
            "SELECT to_char(r.received_on, 'YYYY-MM') AS month, sum(" + INCASSO_NETTO + ") AS total"
                    + " FROM tenant_payment_receipts r JOIN tenant_payment_dues d ON d.id = r.due_id"
                    + " WHERE r.received_on >= ? AND r.received_on < ?" + NON_DEMO + " GROUP BY 1"};
        for (int k = 0; k < sql.length; k++) {
            int col = k;
            jdbc.query(sql[k], rs -> {
                BigDecimal[] row = months.get(rs.getString("month"));
                if (row != null) {
                    row[col] = rs.getBigDecimal("total");
                }
            }, p.from(), p.to());
        }
        return months.entrySet().stream().map(e -> new MeseDto(e.getKey(), e.getValue()[0], e.getValue()[1],
                e.getValue()[2])).toList();
    }

    /** Aziende clienti esistenti ed eliminate (dai dati economici conservati); i tenant demo restano fuori. */
    private Map<UUID, String> nomi() {
        Map<UUID, String> names = new HashMap<>();
        jdbc.query("SELECT id, name FROM tenants WHERE kind = 'customer'", rs -> {
            names.put(rs.getObject("id", UUID.class), rs.getString("name"));
        });
        jdbc.query("SELECT h.tenant_id, h.name FROM tenant_economic_holders h"
                + " WHERE NOT EXISTS (SELECT 1 FROM tenants x WHERE x.id = h.tenant_id)", rs -> {
            names.putIfAbsent(rs.getObject("tenant_id", UUID.class), rs.getString("name"));
        });
        return names;
    }

    private BigDecimal amount(String sql, Object... args) {
        BigDecimal v = jdbc.queryForObject(sql, BigDecimal.class, args);
        return v == null ? BigDecimal.ZERO : v;
    }

    private long count(String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        return n == null ? 0 : n;
    }

    private BigDecimal sum(LocalDate from, LocalDate to, String extra) {
        BigDecimal v = jdbc.queryForObject("SELECT coalesce(sum(c.amount_eur), 0) FROM platform_costs c "
                + "WHERE c.incurred_on >= ? AND c.incurred_on < ?" + (extra == null ? "" : " AND " + extra),
                BigDecimal.class, from, to);
        return v == null ? BigDecimal.ZERO : v;
    }

    private int usedUsers(UUID tenantId) {
        try {
            return identity.countUsers(tenantId);
        } catch (AmministrazioneIdentitaException e) {
            return -1;
        }
    }

    // --- Esportazione CSV -------------------------------------------------------------------------

    private static final String BOM = "﻿";

    public String clientsCsv(String type, int year, int n, AmministratorePiattaforma admin) {
        DashboardDto d = dashboard(type, year, n);
        StringBuilder out = new StringBuilder(BOM).append("Cliente;Stato;Utenti acquistati;Utenti usati;")
                .append("Scadenza licenza;Scadenza contratto;Quota mensile netta (EUR);Incassato netto (EUR);")
                .append("In ritardo lordo (EUR);Costi attribuiti (EUR);Margine (EUR)\r\n");
        for (ClienteDto c : d.clients()) {
            out.append(csv(c.name())).append(';').append(c.status()).append(';')
                    .append(c.maxUsers() == null ? "" : c.maxUsers()).append(';')
                    .append(c.usedUsers() < 0 ? "" : c.usedUsers()).append(';')
                    .append(c.licenseValidUntil() == null ? "" : c.licenseValidUntil().toString().substring(0, 10))
                    .append(';').append(c.contractEndsOn() == null ? "" : c.contractEndsOn())
                    .append(';').append(importo(c.monthlyFee())).append(';').append(importo(c.collected()))
                    .append(';').append(importo(c.overdue())).append(';').append(importo(c.attributedCosts()))
                    .append(';').append(importo(c.margin())).append("\r\n");
        }
        asPlatform(() -> {
            audit(null, admin, "export.clients", Map.of("period", d.period().from() + "/" + d.period().to()));
            return null;
        });
        return out.toString();
    }

    public String costsCsv(String type, int year, int n, AmministratorePiattaforma admin) {
        PeriodoDto p = period(type, year, n);
        StringBuilder out = new StringBuilder(BOM).append("Data;Importo (EUR);Categoria;Descrizione;Cliente\r\n");
        asPlatform(() -> {
            for (CostoDto c : costsOf(p.from(), p.to())) {
                out.append(c.incurredOn()).append(';').append(importo(c.amountEur())).append(';')
                        .append(csv(c.category())).append(';').append(csv(c.description())).append(';')
                        .append(csv(c.tenantName())).append("\r\n");
            }
            audit(null, admin, "export.costs", Map.of("period", p.from() + "/" + p.to()));
            return null;
        });
        return out.toString();
    }

    private static String importo(BigDecimal v) {
        return v == null ? "" : v.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString().replace('.', ',');
    }

    /** Campo CSV con separatore {@code ;}; neutralizza le formule (= + - @) per i fogli di calcolo. */
    static String csv(String value) {
        if (value == null) {
            return "";
        }
        String v = value;
        if (!v.isEmpty() && "=+-@\t\r".indexOf(v.charAt(0)) >= 0) {
            v = "'" + v;
        }
        if (v.contains(";") || v.contains("\"") || v.contains("\n") || v.contains("\r")) {
            v = "\"" + v.replace("\"", "\"\"") + "\"";
        }
        return v;
    }

    // --- Dettagli ---------------------------------------------------------------------------------

    private <T> T asPlatform(Supplier<T> work) {
        return ContestoWorker.callAs(WORKER, () -> tx.execute(status -> work.get()));
    }

    private void audit(UUID tenantId, AmministratorePiattaforma admin, String action, Map<String, Object> details) {
        try {
            jdbc.update("""
                    INSERT INTO platform_audit (id, tenant_id, actor_id, actor_name, action, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, admin.id(), admin.name(), action, json.writeValueAsString(details));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

}
