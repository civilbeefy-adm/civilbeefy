package it.civilbeefy.api.registroerrori;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.piattaforma.PiattaformaException;
import it.civilbeefy.api.registroerrori.RegistroErroriDtos.DettaglioGruppoDto;
import it.civilbeefy.api.registroerrori.RegistroErroriDtos.GruppoErroreDto;
import it.civilbeefy.api.registroerrori.RegistroErroriDtos.OccorrenzaDto;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Lettura degli errori dell'API per la console (voce 1.6). Solo lettura, quindi nessuna scrittura in
 * {@code platform_audit}. Gira con {@code app.worker = 'platform-admin'}: la RLS di
 * {@code platform_errors} non lascia leggere nient'altro.
 */
@Service
public class RegistroErroriService {

    private static final String WORKER = "platform-admin";
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    private final JdbcTemplate jdbc;

    public RegistroErroriService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Filtri comuni: {@code from} e {@code to} sono giorni (fuso italiano), {@code to} compreso. */
    public record Filtro(LocalDate from, LocalDate to, String level, UUID tenantId, String requestId) {
    }

    public PaginaDto<GruppoErroreDto> gruppi(Filtro filtro, int page, int size) {
        int pageSize = Math.max(1, Math.min(size, 200));
        int pageIndex = Math.max(0, page);
        List<Object> args = new ArrayList<>();
        String where = where(filtro, null, args);
        return ContestoWorker.callAs(WORKER, () -> {
            Long total = jdbc.queryForObject(
                    "SELECT count(DISTINCT e.fingerprint) FROM platform_errors e" + where, Long.class, args.toArray());
            List<Object> rowArgs = new ArrayList<>(args);
            rowArgs.add(pageSize);
            rowArgs.add((long) pageIndex * pageSize);
            List<GruppoErroreDto> rows = jdbc.query(SELECT_GRUPPO + " FROM platform_errors e" + where + """
                     GROUP BY e.fingerprint ORDER BY max(e.occurred_at) DESC, e.fingerprint LIMIT ? OFFSET ?
                    """, this::gruppo, rowArgs.toArray());
            long count = total == null ? 0 : total;
            return new PaginaDto<>(rows, pageIndex, pageSize, count, (int) ((count + pageSize - 1) / pageSize));
        });
    }

    public DettaglioGruppoDto dettaglio(String fingerprint, Filtro filtro, int page, int size) {
        int pageSize = Math.max(1, Math.min(size, 200));
        int pageIndex = Math.max(0, page);
        List<Object> args = new ArrayList<>();
        String where = where(filtro, fingerprint, args);
        return ContestoWorker.callAs(WORKER, () -> {
            List<GruppoErroreDto> gruppi = jdbc.query(SELECT_GRUPPO + " FROM platform_errors e" + where
                    + " GROUP BY e.fingerprint", this::gruppo, args.toArray());
            if (gruppi.isEmpty()) {
                throw new PiattaformaException(HttpStatus.NOT_FOUND, "Errore non trovato");
            }
            List<String> stack = jdbc.queryForList("SELECT e.stack_trace FROM platform_errors e" + where
                    + " ORDER BY e.occurred_at DESC LIMIT 1", String.class, args.toArray());
            Long total = jdbc.queryForObject("SELECT count(*) FROM platform_errors e" + where, Long.class,
                    args.toArray());
            List<Object> rowArgs = new ArrayList<>(args);
            rowArgs.add(pageSize);
            rowArgs.add((long) pageIndex * pageSize);
            List<OccorrenzaDto> rows = jdbc.query("""
                    SELECT e.id, e.occurred_at, e.level, e.tenant_id, t.name AS tenant_name, e.request_id
                    FROM platform_errors e LEFT JOIN tenants t ON t.id = e.tenant_id
                    """ + where + " ORDER BY e.occurred_at DESC, e.id LIMIT ? OFFSET ?", this::occorrenza,
                    rowArgs.toArray());
            long count = total == null ? 0 : total;
            return new DettaglioGruppoDto(gruppi.get(0), stack.isEmpty() ? null : stack.get(0),
                    new PaginaDto<>(rows, pageIndex, pageSize, count, (int) ((count + pageSize - 1) / pageSize)));
        });
    }

    private static final String SELECT_GRUPPO = """
            SELECT e.fingerprint,
                   CASE WHEN bool_or(e.level = 'ERROR') THEN 'ERROR' ELSE 'WARN' END AS level,
                   (array_agg(e.logger ORDER BY e.occurred_at DESC))[1] AS logger,
                   (array_agg(e.message_template ORDER BY e.occurred_at DESC))[1] AS message_template,
                   (array_agg(e.exception_class ORDER BY e.occurred_at DESC))[1] AS exception_class,
                   count(*) AS occurrences, count(DISTINCT e.tenant_id) AS tenants,
                   min(e.occurred_at) AS first_at, max(e.occurred_at) AS last_at
            """;

    private static String where(Filtro f, String fingerprint, List<Object> args) {
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        if (fingerprint != null) {
            where.append(" AND e.fingerprint = ?");
            args.add(fingerprint);
        }
        if (f.from() != null) {
            where.append(" AND e.occurred_at >= ?");
            args.add(java.sql.Timestamp.from(f.from().atStartOfDay(FUSO).toInstant()));
        }
        if (f.to() != null) {
            where.append(" AND e.occurred_at < ?");
            args.add(java.sql.Timestamp.from(f.to().plusDays(1).atStartOfDay(FUSO).toInstant()));
        }
        if (f.level() != null && !f.level().isBlank()) {
            if (!f.level().equals("WARN") && !f.level().equals("ERROR")) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Livello non valido: " + f.level());
            }
            where.append(" AND e.level = ?");
            args.add(f.level());
        }
        if (f.tenantId() != null) {
            where.append(" AND e.tenant_id = ?");
            args.add(f.tenantId());
        }
        if (f.requestId() != null && !f.requestId().isBlank()) {
            where.append(" AND e.request_id = ?");
            args.add(f.requestId().trim());
        }
        return where.toString();
    }

    private GruppoErroreDto gruppo(ResultSet rs, int row) throws SQLException {
        return new GruppoErroreDto(rs.getString("fingerprint"), rs.getString("level"), rs.getString("logger"),
                rs.getString("message_template"), rs.getString("exception_class"), rs.getLong("occurrences"),
                rs.getLong("tenants"), rs.getTimestamp("first_at").toInstant(), rs.getTimestamp("last_at").toInstant());
    }

    private OccorrenzaDto occorrenza(ResultSet rs, int row) throws SQLException {
        return new OccorrenzaDto(rs.getObject("id", UUID.class), rs.getTimestamp("occurred_at").toInstant(),
                rs.getString("level"), rs.getObject("tenant_id", UUID.class), rs.getString("tenant_name"),
                rs.getString("request_id"));
    }
}
