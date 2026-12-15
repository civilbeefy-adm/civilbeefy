package it.civilbeefy.api.economia;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.economia.EconomiaDtos.CondizioneDto;
import it.civilbeefy.api.economia.EconomiaDtos.CondizioneInput;
import it.civilbeefy.api.economia.EconomiaDtos.IncassoDto;
import it.civilbeefy.api.economia.EconomiaDtos.IncassoInput;
import it.civilbeefy.api.economia.EconomiaDtos.MeseRiepilogoDto;
import it.civilbeefy.api.economia.EconomiaDtos.RigaRiepilogoDto;
import it.civilbeefy.api.economia.EconomiaDtos.RiepilogoDto;
import it.civilbeefy.api.economia.EconomiaDtos.ScadenzaDto;
import it.civilbeefy.api.economia.EconomiaDtos.ScadenzaInput;
import it.civilbeefy.api.economia.EconomiaDtos.StatoFatturazioneDto;
import it.civilbeefy.api.economia.EconomiaDtos.StornoInput;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Condizioni economiche, scadenze e incassi delle aziende (tabelle {@code tenant_pricing},
 * {@code tenant_payment_*} e {@code tenant_billing_state}, visibili solo alla piattaforma: RLS con
 * {@code app.worker = 'platform-admin'}). Non apre transazioni né worker: li fornisce l'orchestrazione della
 * console, che registra anche {@code platform_audit}. Le tabelle non hanno chiave esterna verso
 * {@code tenants} (ADR 0033): ogni query filtra comunque per azienda. Lo stato di una scadenza non è
 * memorizzato: si calcola dagli incassi, così non può diventare incoerente.
 */
@Component
public class EconomiaService {

    public static final String SISTEMA = "system";
    public static final int SOGLIA_SOSPENSIONE_PREDEFINITA = 30;
    private static final BigDecimal CENTO = BigDecimal.valueOf(100);

    private final JdbcTemplate jdbc;

    EconomiaService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // --- Condizioni ----------------------------------------------------------------------------

    private static final String SELECT_CONDIZIONI = """
            SELECT id, valid_from, sale_price, unit_fee, vat_rate, discount_percent, free_months, due_day, notes,
                   created_at, created_by_name
            FROM tenant_pricing""";

    public List<CondizioneDto> condizioni(UUID tenantId) {
        return jdbc.query(SELECT_CONDIZIONI + " WHERE tenant_id = ? ORDER BY valid_from DESC",
                (rs, n) -> condizione(rs), tenantId);
    }

    /** La condizione in vigore alla data: quella con decorrenza più recente non successiva. */
    public Optional<CondizioneDto> vigente(UUID tenantId, LocalDate on) {
        return jdbc.query(SELECT_CONDIZIONI + " WHERE tenant_id = ? AND valid_from <= ? ORDER BY valid_from DESC LIMIT 1",
                (rs, n) -> condizione(rs), tenantId, on).stream().findFirst();
    }

    /**
     * Registra una condizione (mai modificata dopo). Idempotente con lo stesso id e gli stessi dati; un'altra
     * condizione con la stessa decorrenza, o lo stesso id con altri dati, è un conflitto. {@code true} se nuova.
     */
    public boolean salvaCondizione(UUID tenantId, UUID id, CondizioneInput in, String adminId, String adminName) {
        CondizioneDto wanted = new CondizioneDto(id, in.validFrom(), money(in.salePrice()), money(in.unitFee()),
                percent(in.vatRate(), 22), percent(in.discountPercent(), 0),
                in.freeMonths() == null ? 0 : in.freeMonths(), in.dueDay() == null ? 1 : in.dueDay(),
                blankToNull(in.notes()), null, null);
        Optional<CondizioneDto> existing = jdbc.query(SELECT_CONDIZIONI + " WHERE id = ? AND tenant_id = ?",
                (rs, n) -> condizione(rs), id, tenantId).stream().findFirst();
        if (existing.isPresent()) {
            CondizioneDto e = existing.get();
            boolean same = e.validFrom().equals(wanted.validFrom()) && same(e.salePrice(), wanted.salePrice())
                    && same(e.unitFee(), wanted.unitFee()) && same(e.vatRate(), wanted.vatRate())
                    && same(e.discountPercent(), wanted.discountPercent()) && e.freeMonths() == wanted.freeMonths()
                    && e.dueDay() == wanted.dueDay() && java.util.Objects.equals(e.notes(), wanted.notes());
            if (!same) {
                throw conflict("Le condizioni economiche non si modificano: registra una nuova decorrenza");
            }
            return false;
        }
        Integer sameStart = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_pricing WHERE tenant_id = ? AND valid_from = ?", Integer.class,
                tenantId, in.validFrom());
        if (sameStart != null && sameStart > 0) {
            throw conflict("Esiste già una condizione con questa decorrenza");
        }
        try {
            jdbc.update("""
                    INSERT INTO tenant_pricing (id, tenant_id, valid_from, sale_price, unit_fee, vat_rate,
                        discount_percent, free_months, due_day, notes, created_by, created_by_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, tenantId, wanted.validFrom(), wanted.salePrice(), wanted.unitFee(), wanted.vatRate(),
                    wanted.discountPercent(), wanted.freeMonths(), wanted.dueDay(), wanted.notes(), adminId, adminName);
        } catch (DuplicateKeyException e) {
            throw conflict("Identificativo già in uso");
        }
        return true;
    }

    // --- Scadenze --------------------------------------------------------------------------------

    private static final String SELECT_SCADENZE = """
            SELECT d.tenant_id, d.id, d.period_month, d.due_on, d.users_billed, d.amount_net, d.vat_rate, d.amount_gross, d.status,
                   d.notes, d.created_by,
                   COALESCE((SELECT sum(r.amount) FROM tenant_payment_receipts r WHERE r.due_id = d.id), 0) AS received
            FROM tenant_payment_dues d""";

    /** Dalla più recente; ogni scadenza porta i suoi incassi (e storni) in ordine di data. */
    public List<ScadenzaDto> scadenze(UUID tenantId, LocalDate today) {
        Map<UUID, List<IncassoDto>> receipts = new LinkedHashMap<>();
        jdbc.query("""
                SELECT id, due_id, received_on, amount, reverses_id, method, invoice_ref, notes, created_at, created_by_name
                FROM tenant_payment_receipts WHERE tenant_id = ? ORDER BY received_on, created_at
                """, rs -> {
            receipts.computeIfAbsent(rs.getObject("due_id", UUID.class), k -> new ArrayList<>()).add(incasso(rs));
        }, tenantId);
        return jdbc.query(SELECT_SCADENZE + " WHERE d.tenant_id = ? ORDER BY d.period_month DESC",
                (rs, n) -> scadenza(rs, today, receipts.getOrDefault(rs.getObject("id", UUID.class), List.of())), tenantId);
    }

    /** Scadenza di un'azienda nell'elenco di tutte le aziende (pagina Pagamenti della console). */
    public record ScadenzaAzienda(UUID tenantId, ScadenzaDto due) {
    }

    /**
     * Scadenze di tutte le aziende, senza incassi: quelle del mese di competenza indicato oppure, senza mese,
     * quelle ancora aperte con un residuo da incassare (l'elenco resta limitato). Dalla scadenza più vecchia.
     */
    public List<ScadenzaAzienda> scadenzeDiTutte(YearMonth month, LocalDate today) {
        String where = month != null ? " WHERE d.period_month = ?"
                : " WHERE d.status = 'open' AND d.amount_gross > COALESCE((SELECT sum(r.amount)"
                + " FROM tenant_payment_receipts r WHERE r.due_id = d.id), 0)";
        Object[] args = month != null ? new Object[] {month.atDay(1)} : new Object[0];
        return jdbc.query(SELECT_SCADENZE + where
                        + " ORDER BY d.due_on, d.tenant_id",
                (rs, n) -> new ScadenzaAzienda(rs.getObject("tenant_id", UUID.class), scadenza(rs, today, List.of())),
                args);
    }

    /** Crea o corregge a mano una scadenza (upsert idempotente); {@code true} se l'ha creata. */
    public boolean salvaScadenza(UUID tenantId, UUID id, ScadenzaInput in, String adminId) {
        require(in.periodMonth().getDayOfMonth() == 1, "Il mese di competenza è il primo giorno del mese");
        BigDecimal net = money(in.amountNet());
        BigDecimal vat = percent(in.vatRate(), 22);
        BigDecimal gross = lordo(net, vat);
        // Prima il lock, poi la somma in un'istruzione a parte: con READ COMMITTED lo snapshot dell'istruzione che
        // blocca non vedrebbe gli incassi confermati mentre attendeva.
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT period_month, status FROM tenant_payment_dues WHERE id = ? AND tenant_id = ? FOR UPDATE", id, tenantId);
        if (rows.isEmpty()) {
            String status = in.status() == null ? "open" : in.status();
            try {
                jdbc.update("""
                        INSERT INTO tenant_payment_dues (id, tenant_id, period_month, due_on, users_billed, amount_net,
                            vat_rate, amount_gross, status, notes, created_by, updated_by)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """, id, tenantId, in.periodMonth(), in.dueOn(), in.usersBilled(), net, vat, gross, status,
                        blankToNull(in.notes()), adminId, adminId);
            } catch (DuplicateKeyException e) {
                throw conflict("Esiste già una scadenza per questo mese, o l'identificativo è già in uso");
            }
            return true;
        }
        String status = in.status() == null ? (String) rows.get(0).get("status") : in.status();
        BigDecimal received = jdbc.queryForObject(
                "SELECT COALESCE(sum(amount), 0) FROM tenant_payment_receipts WHERE due_id = ?", BigDecimal.class, id);
        require(((java.sql.Date) rows.get(0).get("period_month")).toLocalDate().equals(in.periodMonth()),
                "Il mese di competenza non si modifica");
        if (received.compareTo(gross) > 0) {
            throw conflict("L'importo è inferiore a quanto già incassato");
        }
        if ("cancelled".equals(status) && received.signum() != 0) {
            throw conflict("Una scadenza con incassi non si annulla: stornali prima");
        }
        jdbc.update("""
                UPDATE tenant_payment_dues SET due_on = ?, users_billed = ?, amount_net = ?, vat_rate = ?,
                       amount_gross = ?, status = ?, notes = ?, updated_at = now(), updated_by = ?
                WHERE id = ? AND tenant_id = ?
                """, in.dueOn(), in.usersBilled(), net, vat, gross, status, blankToNull(in.notes()), adminId, id, tenantId);
        return false;
    }

    /**
     * Genera la scadenza del mese di {@code today} dalla condizione in vigore: tariffa × utenti × (1 − sconto),
     * a 0 nei mesi gratuiti contati dalla decorrenza. Idempotente (unica per azienda e mese); {@code empty} se
     * non c'è una condizione o la scadenza esiste già. L'importo si congela: non segue le variazioni successive.
     */
    public Optional<UUID> genera(UUID tenantId, int users, LocalDate today) {
        LocalDate month = today.withDayOfMonth(1);
        Optional<CondizioneDto> condition = vigente(tenantId, month.plusMonths(1).minusDays(1));
        if (condition.isEmpty()) {
            return Optional.empty();
        }
        CondizioneDto c = condition.get();
        BigDecimal net = quota(c, users, month);
        UUID id = UUID.randomUUID();
        int inserted = jdbc.update("""
                INSERT INTO tenant_payment_dues (id, tenant_id, period_month, due_on, users_billed, amount_net,
                    vat_rate, amount_gross, created_by, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (tenant_id, period_month) DO NOTHING
                """, id, tenantId, month, month.withDayOfMonth(c.dueDay()), users, net, c.vatRate(),
                lordo(net, c.vatRate()), SISTEMA, SISTEMA);
        return inserted == 0 ? Optional.empty() : Optional.of(id);
    }

    // --- Incassi ---------------------------------------------------------------------------------

    /** Registra un incasso; la somma degli incassi non supera il lordo. Idempotente; {@code true} se nuovo. */
    public boolean registraIncasso(UUID tenantId, UUID dueId, UUID id, IncassoInput in, String adminId, String adminName) {
        BigDecimal amount = money(in.amount());
        Optional<IncassoDto> existing = incasso(tenantId, id);
        if (existing.isPresent()) {
            IncassoDto e = existing.get();
            if (!dueDi(tenantId, id).equals(dueId) || e.reversesId() != null || !same(e.amount(), amount)
                    || !e.receivedOn().equals(in.receivedOn()) || !e.method().equals(in.method())) {
                throw conflict("Identificativo già usato per un altro incasso");
            }
            return false;
        }
        Scadenza due = bloccaScadenza(tenantId, dueId);
        if (due.cancelled()) {
            throw conflict("La scadenza è annullata");
        }
        if (due.received().add(amount).compareTo(due.gross()) > 0) {
            throw conflict("L'incasso supera il lordo della scadenza: correggi la scadenza o apri una nota");
        }
        inserisciIncasso(tenantId, dueId, id, in.receivedOn(), amount, null, in.method(), blankToNull(in.invoiceRef()),
                blankToNull(in.notes()), adminId, adminName);
        return true;
    }

    /** Annulla per intero un incasso con una riga di segno opposto e il motivo. Idempotente; {@code true} se nuovo. */
    public boolean storna(UUID tenantId, UUID dueId, UUID receiptId, UUID reversalId, StornoInput in,
                          String adminId, String adminName) {
        Optional<IncassoDto> existing = incasso(tenantId, reversalId);
        if (existing.isPresent()) {
            if (!receiptId.equals(existing.get().reversesId()) || !dueDi(tenantId, reversalId).equals(dueId)) {
                throw conflict("Identificativo già usato per un altro incasso");
            }
            return false;
        }
        bloccaScadenza(tenantId, dueId);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT amount, method, invoice_ref FROM tenant_payment_receipts
                WHERE id = ? AND due_id = ? AND tenant_id = ?
                """, receiptId, dueId, tenantId);
        if (rows.isEmpty()) {
            throw new EconomiaException(HttpStatus.NOT_FOUND, "Incasso non trovato");
        }
        BigDecimal amount = (BigDecimal) rows.get(0).get("amount");
        if (amount.signum() <= 0) {
            throw conflict("Uno storno non si storna");
        }
        Integer reversed = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_payment_receipts WHERE reverses_id = ?", Integer.class, receiptId);
        if (reversed != null && reversed > 0) {
            throw conflict("L'incasso è già stato stornato");
        }
        inserisciIncasso(tenantId, dueId, reversalId, in.receivedOn(), amount.negate(), receiptId,
                (String) rows.get(0).get("method"), (String) rows.get(0).get("invoice_ref"), in.notes().trim(),
                adminId, adminName);
        return true;
    }

    private void inserisciIncasso(UUID tenantId, UUID dueId, UUID id, LocalDate on, BigDecimal amount, UUID reverses,
                                  String method, String invoiceRef, String notes, String adminId, String adminName) {
        try {
            jdbc.update("""
                    INSERT INTO tenant_payment_receipts (id, due_id, tenant_id, received_on, amount, reverses_id, method,
                        invoice_ref, notes, created_by, created_by_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, dueId, tenantId, on, amount, reverses, method, invoiceRef, notes, adminId, adminName);
        } catch (DuplicateKeyException e) {
            throw conflict("Identificativo già in uso");
        }
    }

    private record Scadenza(BigDecimal gross, BigDecimal received, boolean cancelled) {
    }

    /**
     * Blocca la riga (incassi concorrenti sulla stessa scadenza si accodano) e solo dopo legge lordo e incassato, in
     * un'istruzione nuova: con READ COMMITTED vede gli incassi confermati durante l'attesa.
     */
    private Scadenza bloccaScadenza(UUID tenantId, UUID dueId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT amount_gross, status FROM tenant_payment_dues WHERE id = ? AND tenant_id = ? FOR UPDATE", dueId, tenantId);
        if (rows.isEmpty()) {
            throw new EconomiaException(HttpStatus.NOT_FOUND, "Scadenza non trovata");
        }
        BigDecimal received = jdbc.queryForObject(
                "SELECT COALESCE(sum(amount), 0) FROM tenant_payment_receipts WHERE due_id = ?", BigDecimal.class, dueId);
        return new Scadenza((BigDecimal) rows.get(0).get("amount_gross"), received, "cancelled".equals(rows.get(0).get("status")));
    }

    private Optional<IncassoDto> incasso(UUID tenantId, UUID id) {
        return jdbc.query("""
                SELECT id, due_id, received_on, amount, reverses_id, method, invoice_ref, notes, created_at, created_by_name
                FROM tenant_payment_receipts WHERE id = ? AND tenant_id = ?
                """, (rs, n) -> incasso(rs), id, tenantId).stream().findFirst();
    }

    private UUID dueDi(UUID tenantId, UUID receiptId) {
        return jdbc.queryForObject("SELECT due_id FROM tenant_payment_receipts WHERE id = ? AND tenant_id = ?",
                UUID.class, receiptId, tenantId);
    }

    // --- Stato di fatturazione ------------------------------------------------------------------------

    public StatoFatturazioneDto statoFatturazione(UUID tenantId) {
        return jdbc.query("SELECT auto_suspend_days, auto_suspended_at, reactivated_at FROM tenant_billing_state WHERE tenant_id = ?",
                (rs, n) -> new StatoFatturazioneDto((Integer) rs.getObject("auto_suspend_days"),
                        rs.getTimestamp("auto_suspended_at") == null ? null : rs.getTimestamp("auto_suspended_at").toInstant(),
                        rs.getTimestamp("reactivated_at") == null ? null : rs.getTimestamp("reactivated_at").toInstant()),
                tenantId).stream().findFirst()
                .orElse(new StatoFatturazioneDto(SOGLIA_SOSPENSIONE_PREDEFINITA, null, null));
    }

    public void salvaSogliaSospensione(UUID tenantId, Integer days) {
        jdbc.update("""
                INSERT INTO tenant_billing_state (tenant_id, auto_suspend_days) VALUES (?, ?)
                ON CONFLICT (tenant_id) DO UPDATE SET auto_suspend_days = EXCLUDED.auto_suspend_days
                """, tenantId, days);
    }

    /** Registra la sospensione automatica (voce 1.5b): la riattivazione resta manuale. */
    public void segnaSospensioneAutomatica(UUID tenantId, Instant at) {
        jdbc.update("""
                INSERT INTO tenant_billing_state (tenant_id, auto_suspend_days, auto_suspended_at) VALUES (?, ?, ?)
                ON CONFLICT (tenant_id) DO UPDATE SET auto_suspended_at = EXCLUDED.auto_suspended_at
                """, tenantId, SOGLIA_SOSPENSIONE_PREDEFINITA, Timestamp.from(at));
    }

    // --- Processo giornaliero (voce 1.5b) ------------------------------------------------------------

    /**
     * Arretrato di un'azienda: la scadenza non pagata più vecchia, il residuo totale in ritardo e la soglia di
     * sospensione automatica ({@code null} = disattivata; predefinita se l'azienda non ha ancora uno stato).
     */
    public record Arretrato(UUID tenantId, LocalDate oldestDueOn, BigDecimal amount, Integer autoSuspendDays,
                            Instant reactivatedAt) {

        /**
         * Primo giorno in cui l'azienda va sospesa: oltre la soglia, contata da {@code max(scadenza, riattivazione)}
         * perché una riattivazione manuale non riporti subito alla sospensione. {@code null} se la soglia è disattivata.
         */
        public LocalDate sospensioneIl(ZoneId zone) {
            if (autoSuspendDays == null) {
                return null;
            }
            LocalDate start = oldestDueOn;
            if (reactivatedAt != null && LocalDate.ofInstant(reactivatedAt, zone).isAfter(start)) {
                start = LocalDate.ofInstant(reactivatedAt, zone);
            }
            return start.plusDays(autoSuspendDays + 1L);
        }
    }

    /** Aziende con almeno una scadenza scaduta prima di {@code today}, non annullata e non incassata del tutto. */
    public List<Arretrato> arretrati(LocalDate today) {
        return jdbc.query("""
                WITH residui AS (
                    SELECT d.tenant_id, d.due_on, d.amount_gross
                           - COALESCE((SELECT sum(r.amount) FROM tenant_payment_receipts r WHERE r.due_id = d.id), 0) AS residuo
                    FROM tenant_payment_dues d
                    WHERE d.status = 'open' AND d.due_on < ?)
                SELECT r.tenant_id, min(r.due_on) AS oldest, sum(r.residuo) AS amount,
                       b.tenant_id IS NOT NULL AS has_state, b.auto_suspend_days, b.reactivated_at
                FROM residui r LEFT JOIN tenant_billing_state b ON b.tenant_id = r.tenant_id
                WHERE r.residuo > 0
                GROUP BY r.tenant_id, b.tenant_id, b.auto_suspend_days, b.reactivated_at
                ORDER BY min(r.due_on)
                """, (rs, n) -> new Arretrato(rs.getObject("tenant_id", UUID.class),
                        rs.getDate("oldest").toLocalDate(), rs.getBigDecimal("amount"),
                        rs.getBoolean("has_state") ? (Integer) rs.getObject("auto_suspend_days") : SOGLIA_SOSPENSIONE_PREDEFINITA,
                        rs.getTimestamp("reactivated_at") == null ? null : rs.getTimestamp("reactivated_at").toInstant()),
                today);
    }

    /** Scadenza ancora da incassare (residuo lordo positivo), per il riepilogo giornaliero. */
    public record DaIncassare(UUID tenantId, LocalDate periodMonth, LocalDate dueOn, BigDecimal balance) {
    }

    /** Scadenze non annullate con residuo da incassare e scadenza tra {@code from} e {@code to} (inclusi). */
    public List<DaIncassare> daIncassare(LocalDate from, LocalDate to) {
        return jdbc.query("""
                SELECT tenant_id, period_month, due_on, residuo FROM (
                    SELECT d.tenant_id, d.period_month, d.due_on, d.amount_gross
                           - COALESCE((SELECT sum(r.amount) FROM tenant_payment_receipts r WHERE r.due_id = d.id), 0) AS residuo
                    FROM tenant_payment_dues d
                    WHERE d.status = 'open' AND d.due_on BETWEEN ? AND ?) s
                WHERE residuo > 0
                ORDER BY due_on, tenant_id
                """, (rs, n) -> new DaIncassare(rs.getObject("tenant_id", UUID.class),
                        rs.getDate("period_month").toLocalDate(), rs.getDate("due_on").toLocalDate(),
                        rs.getBigDecimal("residuo")), from, to);
    }

    // --- Riepiloghi ------------------------------------------------------------------------------------

    /** Incassato, da incassare (anche parziale, non ancora scaduto) e in ritardo di un'azienda. */
    public static RiepilogoDto riepilogo(List<ScadenzaDto> dues) {
        BigDecimal received = BigDecimal.ZERO;
        BigDecimal toCollect = BigDecimal.ZERO;
        BigDecimal overdue = BigDecimal.ZERO;
        for (ScadenzaDto d : dues) {
            if ("cancelled".equals(d.state())) {
                continue;
            }
            received = received.add(d.received());
            if ("overdue".equals(d.state())) {
                overdue = overdue.add(d.balance());
            } else if ("to_collect".equals(d.state()) || "partial".equals(d.state())) {
                toCollect = toCollect.add(d.balance());
            }
        }
        return new RiepilogoDto(received, toCollect, overdue);
    }

    /**
     * Per mese e per azienda: ricavi attesi (scadenze non annullate, per mese di competenza), incassato (per mese di
     * incasso, lordo) e ritardi. Include anche le aziende eliminate (nome da {@code tenant_economic_holders}, a
     * cura dell'orchestrazione: qui il nome è vuoto).
     */
    public List<MeseRiepilogoDto> riepilogoMensile(YearMonth from, YearMonth to, LocalDate today) {
        Map<String, Map<UUID, Riga>> months = new TreeMap<>();
        jdbc.query("""
                SELECT d.tenant_id, d.period_month, d.due_on, d.amount_net, d.amount_gross,
                       COALESCE((SELECT sum(r.amount) FROM tenant_payment_receipts r WHERE r.due_id = d.id), 0) AS received
                FROM tenant_payment_dues d
                WHERE d.status = 'open' AND d.period_month BETWEEN ? AND ?
                """, rs -> {
            Riga r = riga(months, YearMonth.from(rs.getDate("period_month").toLocalDate()), rs.getObject("tenant_id", UUID.class));
            BigDecimal gross = rs.getBigDecimal("amount_gross");
            BigDecimal balance = gross.subtract(rs.getBigDecimal("received"));
            r.expectedNet = r.expectedNet.add(rs.getBigDecimal("amount_net"));
            r.expectedGross = r.expectedGross.add(gross);
            if (balance.signum() > 0 && rs.getDate("due_on").toLocalDate().isBefore(today)) {
                r.overdueCount++;
                r.overdueGross = r.overdueGross.add(balance);
            }
        }, from.atDay(1), to.atDay(1));
        jdbc.query("""
                SELECT tenant_id, date_trunc('month', received_on)::date AS month, sum(amount) AS collected
                FROM tenant_payment_receipts WHERE received_on >= ? AND received_on < ?
                GROUP BY tenant_id, date_trunc('month', received_on)
                """, rs -> {
            riga(months, YearMonth.from(rs.getDate("month").toLocalDate()), rs.getObject("tenant_id", UUID.class)).collected =
                    rs.getBigDecimal("collected");
        }, from.atDay(1), to.plusMonths(1).atDay(1));
        return months.entrySet().stream().map(m -> new MeseRiepilogoDto(m.getKey(), m.getValue().entrySet().stream()
                .map(e -> new RigaRiepilogoDto(e.getKey(), null, e.getValue().expectedNet, e.getValue().expectedGross,
                        e.getValue().collected, e.getValue().overdueCount, e.getValue().overdueGross))
                .collect(Collectors.toList()))).collect(Collectors.toList());
    }

    private static final class Riga {
        BigDecimal expectedNet = BigDecimal.ZERO;
        BigDecimal expectedGross = BigDecimal.ZERO;
        BigDecimal collected = BigDecimal.ZERO;
        int overdueCount;
        BigDecimal overdueGross = BigDecimal.ZERO;
    }

    private static Riga riga(Map<String, Map<UUID, Riga>> months, YearMonth month, UUID tenantId) {
        return months.computeIfAbsent(month.toString(), k -> new LinkedHashMap<>()).computeIfAbsent(tenantId, k -> new Riga());
    }

    // --- Calcoli e mappature ---------------------------------------------------------------------------

    /** Stato calcolato di una scadenza (non memorizzato). */
    public static String stato(String status, BigDecimal gross, BigDecimal received, LocalDate dueOn, LocalDate today) {
        if ("cancelled".equals(status)) {
            return "cancelled";
        }
        if (gross.signum() == 0) {
            return "free";
        }
        if (received.compareTo(gross) >= 0) {
            return "paid";
        }
        if (dueOn.isBefore(today)) {
            return "overdue";
        }
        return received.signum() > 0 ? "partial" : "to_collect";
    }

    /** Quota mensile netta del mese {@code month}: tariffa × utenti × (1 − sconto), 0 nei mesi gratuiti. */
    public static BigDecimal quota(CondizioneDto c, int users, LocalDate month) {
        long elapsed = ChronoUnit.MONTHS.between(c.validFrom().withDayOfMonth(1), month.withDayOfMonth(1));
        return elapsed < c.freeMonths() ? money(BigDecimal.ZERO)
                : money(c.unitFee().multiply(BigDecimal.valueOf(users))
                        .multiply(CENTO.subtract(c.discountPercent())).divide(CENTO, 2, RoundingMode.HALF_UP));
    }

    static BigDecimal lordo(BigDecimal net, BigDecimal vatRate) {
        return net.multiply(CENTO.add(vatRate)).divide(CENTO, 2, RoundingMode.HALF_UP);
    }

    private static BigDecimal money(BigDecimal v) {
        return v == null ? null : v.setScale(2, RoundingMode.HALF_UP);
    }

    private static BigDecimal percent(BigDecimal v, int fallback) {
        return (v == null ? BigDecimal.valueOf(fallback) : v).setScale(2, RoundingMode.HALF_UP);
    }

    private static boolean same(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static void require(boolean ok, String message) {
        if (!ok) {
            throw new EconomiaException(HttpStatus.BAD_REQUEST, message);
        }
    }

    private static EconomiaException conflict(String message) {
        return new EconomiaException(HttpStatus.CONFLICT, message);
    }

    private static CondizioneDto condizione(ResultSet rs) throws SQLException {
        return new CondizioneDto(rs.getObject("id", UUID.class), rs.getDate("valid_from").toLocalDate(),
                rs.getBigDecimal("sale_price"), rs.getBigDecimal("unit_fee"), rs.getBigDecimal("vat_rate"),
                rs.getBigDecimal("discount_percent"), rs.getInt("free_months"), rs.getInt("due_day"),
                rs.getString("notes"), rs.getTimestamp("created_at") == null ? null : rs.getTimestamp("created_at").toInstant(),
                rs.getString("created_by_name"));
    }

    private static IncassoDto incasso(ResultSet rs) throws SQLException {
        return new IncassoDto(rs.getObject("id", UUID.class), rs.getDate("received_on").toLocalDate(),
                rs.getBigDecimal("amount"), rs.getObject("reverses_id", UUID.class), rs.getString("method"),
                rs.getString("invoice_ref"), rs.getString("notes"), rs.getTimestamp("created_at").toInstant(),
                rs.getString("created_by_name"));
    }

    private static ScadenzaDto scadenza(ResultSet rs, LocalDate today, List<IncassoDto> receipts) throws SQLException {
        BigDecimal gross = rs.getBigDecimal("amount_gross");
        BigDecimal received = rs.getBigDecimal("received");
        LocalDate dueOn = rs.getDate("due_on").toLocalDate();
        String state = stato(rs.getString("status"), gross, received, dueOn, today);
        return new ScadenzaDto(rs.getObject("id", UUID.class), rs.getDate("period_month").toLocalDate(), dueOn,
                rs.getInt("users_billed"), rs.getBigDecimal("amount_net"), rs.getBigDecimal("vat_rate"), gross, received,
                gross.subtract(received), state, "overdue".equals(state) ? (int) ChronoUnit.DAYS.between(dueOn, today) : 0,
                rs.getString("notes"), SISTEMA.equals(rs.getString("created_by")), receipts);
    }
}
