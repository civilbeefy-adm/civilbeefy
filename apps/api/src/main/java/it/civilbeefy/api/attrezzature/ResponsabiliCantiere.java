package it.civilbeefy.api.attrezzature;

import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Chi avvisare per un cantiere: il responsabile del cantiere e chi oggi ci lavora con uno dei ruoli indicati
 * (segnalazioni sulle attrezzature, riserva del gasolio). Solo persone della rubrica {@code app_users}.
 */
@Component
class ResponsabiliCantiere {

    private final JdbcTemplate jdbc;

    ResponsabiliCantiere(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    Set<String> di(UUID tenantId, UUID siteId, String... ruoli) {
        return new LinkedHashSet<>(jdbc.queryForList("""
                SELECT u.user_id FROM app_users u
                WHERE u.tenant_id = ?
                  AND (u.user_id = (SELECT manager_id FROM sites WHERE id = ? AND tenant_id = ?)
                       OR EXISTS (SELECT 1 FROM workers w
                                  JOIN user_roles ur ON ur.tenant_id = w.tenant_id AND ur.user_id = w.user_id
                                  JOIN tenant_roles r ON r.id = ur.role_id
                                  WHERE w.tenant_id = u.tenant_id AND w.user_id = u.user_id
                                    AND cantiere_persona(w.tenant_id, w.id, oggi_roma()) = ?
                                    AND w.active AND w.deleted_at IS NULL
                                    AND r.code = ANY (?)))
                """, String.class, tenantId, siteId, tenantId, siteId, ruoli));
    }
}
