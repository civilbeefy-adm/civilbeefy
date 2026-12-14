package it.civilbeefy.api.piattaforma;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.economia.EconomiaDtos.CondizioneInput;
import it.civilbeefy.api.economia.EconomiaDtos.EconomiaAziendaDto;
import it.civilbeefy.api.economia.EconomiaDtos.IncassoInput;
import it.civilbeefy.api.economia.EconomiaDtos.MeseRiepilogoDto;
import it.civilbeefy.api.economia.EconomiaDtos.RiepilogoPiattaformaDto;
import it.civilbeefy.api.economia.EconomiaDtos.RigaScadenzaDto;
import it.civilbeefy.api.economia.EconomiaDtos.ScadenzaDto;
import it.civilbeefy.api.economia.EconomiaDtos.ScadenzaInput;
import it.civilbeefy.api.economia.EconomiaDtos.StatoFatturazioneInput;
import it.civilbeefy.api.economia.EconomiaDtos.StornoInput;
import it.civilbeefy.api.economia.EconomiaService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Condizioni economiche e pagamenti di un'azienda dalla console (voce 1.5, ADR 0033): apre transazione e worker
 * {@code platform-admin} e registra ogni operazione in {@code platform_audit} (azienda, importo e identificativi:
 * mai altri dati). Solo online, solo per gli amministratori della piattaforma.
 */
@Service
public class EconomiaPiattaformaService {

    static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    private static final int MESI_MASSIMI_RIEPILOGO = 36;
    private static final Set<String> STATI = Set.of("free", "to_collect", "partial", "paid", "overdue", "cancelled");

    private final PiattaformaService piattaforma;
    private final EconomiaService economia;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public EconomiaPiattaformaService(PiattaformaService piattaforma, EconomiaService economia, JdbcTemplate jdbc,
                                      Clock clock) {
        this.piattaforma = piattaforma;
        this.economia = economia;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }

    public EconomiaAziendaDto scheda(UUID tenantId) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            return costruisciScheda(tenantId);
        });
    }

    private EconomiaAziendaDto costruisciScheda(UUID tenantId) {
        LocalDate today = oggi();
        List<ScadenzaDto> dues = economia.scadenze(tenantId, today);
        return new EconomiaAziendaDto(piattaforma.utentiAcquistati(tenantId),
                economia.vigente(tenantId, today).orElse(null), economia.condizioni(tenantId), dues,
                EconomiaService.riepilogo(dues), economia.statoFatturazione(tenantId));
    }

    public EconomiaAziendaDto salvaCondizione(UUID tenantId, UUID id, CondizioneInput in, AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            if (economia.salvaCondizione(tenantId, id, in, admin.id(), admin.name())) {
                piattaforma.audit(tenantId, admin, "pricing.create", Map.of("pricingId", id,
                        "validFrom", in.validFrom().toString(), "unitFee", in.unitFee()));
            }
            return costruisciScheda(tenantId);
        });
    }

    public EconomiaAziendaDto salvaScadenza(UUID tenantId, UUID id, ScadenzaInput in, AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            boolean created = economia.salvaScadenza(tenantId, id, in, admin.id());
            piattaforma.audit(tenantId, admin, created ? "due.create" : "due.update", Map.of("dueId", id,
                    "periodMonth", in.periodMonth().toString(), "amountNet", in.amountNet(),
                    "status", in.status() == null ? "open" : in.status()));
            return costruisciScheda(tenantId);
        });
    }

    public EconomiaAziendaDto registraIncasso(UUID tenantId, UUID dueId, UUID id, IncassoInput in,
                                              AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            if (economia.registraIncasso(tenantId, dueId, id, in, admin.id(), admin.name())) {
                piattaforma.audit(tenantId, admin, "receipt.create", Map.of("dueId", dueId, "receiptId", id,
                        "amount", in.amount()));
            }
            return costruisciScheda(tenantId);
        });
    }

    public EconomiaAziendaDto storna(UUID tenantId, UUID dueId, UUID receiptId, UUID reversalId, StornoInput in,
                                     AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            if (economia.storna(tenantId, dueId, receiptId, reversalId, in, admin.id(), admin.name())) {
                piattaforma.audit(tenantId, admin, "receipt.reverse", Map.of("dueId", dueId, "receiptId", receiptId,
                        "reversalId", reversalId));
            }
            return costruisciScheda(tenantId);
        });
    }

    public EconomiaAziendaDto salvaSoglia(UUID tenantId, StatoFatturazioneInput in, AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            economia.salvaSogliaSospensione(tenantId, in.autoSuspendDays());
            Map<String, Object> details = new HashMap<>();
            details.put("autoSuspendDays", in.autoSuspendDays());
            piattaforma.audit(tenantId, admin, "billing.update", details);
            return costruisciScheda(tenantId);
        });
    }

    /**
     * Genera le scadenze del mese corrente per le aziende attive con una condizione in vigore (idempotente:
     * quelle che ci sono già non si toccano). Restituisce quante ne ha create.
     */
    public int generaMese(AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> generaScadenze(admin, oggi()));
    }

    /** Come {@link #generaMese}, dentro una transazione {@code platform-admin} già aperta (anche dal processo giornaliero). */
    int generaScadenze(AmministratorePiattaforma admin, LocalDate today) {
        int created = 0;
        for (Map<String, Object> t : jdbc.queryForList("""
                SELECT t.id, (SELECT l.max_users FROM licenses l WHERE l.tenant_id = t.id
                              ORDER BY l.valid_from DESC LIMIT 1) AS users
                FROM tenants t WHERE t.status = 'active' ORDER BY t.created_at""")) {
            UUID tenantId = (UUID) t.get("id");
            Number users = (Number) t.get("users");
            if (users != null && economia.genera(tenantId, users.intValue(), today).isPresent()) {
                created++;
                piattaforma.audit(tenantId, admin, "due.generate",
                        Map.of("periodMonth", today.withDayOfMonth(1).toString(), "users", users.intValue()));
            }
        }
        return created;
    }

    /** Dati per la dashboard: per mese e per azienda ricavi attesi, incassi e ritardi; {@code from}/{@code to} come AAAA-MM. */
    public RiepilogoPiattaformaDto riepilogo(String from, String to) {
        LocalDate today = oggi();
        YearMonth end = parse(to, YearMonth.from(today));
        YearMonth start = parse(from, end.minusMonths(11));
        if (start.isAfter(end) || start.plusMonths(MESI_MASSIMI_RIEPILOGO).isBefore(end.plusMonths(1))) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST,
                    "Periodo non valido: al più " + MESI_MASSIMI_RIEPILOGO + " mesi");
        }
        return piattaforma.asPlatform(() -> {
            List<MeseRiepilogoDto> months = economia.riepilogoMensile(start, end, today);
            Map<UUID, String> names = nomi(null);
            List<MeseRiepilogoDto> named = new ArrayList<>();
            for (MeseRiepilogoDto m : months) {
                named.add(new MeseRiepilogoDto(m.month(),
                        m.tenants().stream().map(r -> r.conNome(names.get(r.tenantId()))).toList()));
            }
            Integer active = jdbc.queryForObject("""
                    SELECT count(*) FROM tenants t WHERE t.status = 'active'
                      AND EXISTS (SELECT 1 FROM tenant_pricing p WHERE p.tenant_id = t.id AND p.valid_from <= ?)
                    """, Integer.class, today);
            return new RiepilogoPiattaformaDto(start.toString(), end.toString(), active == null ? 0 : active, named);
        });
    }

    /**
     * Scadenze di tutte le aziende per la pagina Pagamenti: quelle del mese indicato (AAAA-MM) oppure, senza
     * mese, tutte quelle con un residuo da incassare; {@code state} filtra sullo stato calcolato.
     */
    public List<RigaScadenzaDto> scadenze(String month, String state) {
        if (state != null && !state.isBlank() && !STATI.contains(state)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Stato non valido: " + state);
        }
        YearMonth mese = parse(month, null);
        LocalDate today = oggi();
        return piattaforma.asPlatform(() -> {
            Map<UUID, String> statuses = new HashMap<>();
            Map<UUID, String> names = nomi(statuses);
            return economia.scadenzeDiTutte(mese, today).stream()
                    .filter(r -> state == null || state.isBlank() || state.equals(r.due().state()))
                    .map(r -> new RigaScadenzaDto(r.tenantId(), names.get(r.tenantId()), statuses.get(r.tenantId()), r.due()))
                    .toList();
        });
    }

    /** Nomi delle aziende, anche eliminate (dai dati conservati); se richiesto, lo stato di quelle esistenti. */
    private Map<UUID, String> nomi(Map<UUID, String> statuses) {
        Map<UUID, String> names = new HashMap<>();
        jdbc.query("SELECT id, name, status FROM tenants", rs -> {
            UUID id = rs.getObject("id", UUID.class);
            names.put(id, rs.getString("name"));
            if (statuses != null) {
                statuses.put(id, rs.getString("status"));
            }
        });
        jdbc.query("SELECT tenant_id, name FROM tenant_economic_holders", rs -> {
            names.putIfAbsent(rs.getObject("tenant_id", UUID.class), rs.getString("name"));
        });
        return names;
    }

    private static YearMonth parse(String value, YearMonth fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            return YearMonth.parse(value);
        } catch (DateTimeParseException e) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Mese non valido: usa AAAA-MM");
        }
    }
}
