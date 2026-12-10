package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.CampoModificato;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.NotificaConsoleDto;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.NotificheConsoleDto;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Avvisi per gli amministratori di piattaforma (tabella {@code platform_notifications}, V20). */
@Service
class NotificheConsoleService {

    private static final int MASSIMO = 50;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    NotificheConsoleService(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
    }

    NotificheConsoleDto elenca() {
        return comePiattaforma(() -> {
            Integer unread = jdbc.queryForObject("SELECT count(*) FROM platform_notifications WHERE read_at IS NULL",
                    Integer.class);
            List<NotificaConsoleDto> items = jdbc.query("""
                    SELECT n.id, n.tenant_id, t.name, n.type, n.actor_name, n.details::text, n.created_at, n.read_at
                    FROM platform_notifications n JOIN tenants t ON t.id = n.tenant_id
                    ORDER BY n.created_at DESC LIMIT ?
                    """, (rs, i) -> new NotificaConsoleDto(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                    rs.getString(3), rs.getString(4), rs.getString(5), modifiche(rs.getString(6)),
                    rs.getTimestamp(7).toInstant(), rs.getTimestamp(8) == null ? null : rs.getTimestamp(8).toInstant()),
                    MASSIMO);
            return new NotificheConsoleDto(unread == null ? 0 : unread, items);
        });
    }

    /** Segna come letta una notifica (idempotente) o, senza id, tutte. */
    void segnaLette(UUID id, AmministratorePiattaforma admin) {
        comePiattaforma(() -> id == null
                ? jdbc.update("UPDATE platform_notifications SET read_at = now(), read_by = ? WHERE read_at IS NULL",
                admin.id())
                : jdbc.update("UPDATE platform_notifications SET read_at = now(), read_by = ? "
                + "WHERE id = ? AND read_at IS NULL", admin.id(), id));
    }

    private <T> T comePiattaforma(java.util.function.Supplier<T> work) {
        return ContestoWorker.callAs(PiattaformaService.WORKER, () -> tx.execute(status -> work.get()));
    }

    private List<CampoModificato> modifiche(String details) {
        try {
            return json.readValue(json.readTree(details).path("changes").toString(), new TypeReference<>() {
            });
        } catch (JsonProcessingException e) {
            return List.of();
        }
    }
}
