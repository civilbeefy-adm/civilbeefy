package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Allegati dei SAL dei subappaltatori (voce 1.17b: registro di contabilità, stato di avanzamento, fatture), con
 * {@code entityType = subcontract_sals}. Oltre a {@code attachments:read/write} servono i permessi della passiva, e il
 * SAL deve essere di un cantiere nell'ambito dell'utente.
 */
@Configuration
class AllegatiSalConfig {

    static final String ENTITY_TYPE = "subcontract_sals";

    AllegatiSalConfig(VerificheContabilita verifiche, JdbcTemplate jdbc) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(VerificheContabilita.PASSIVA_VIEW, VerificheContabilita.PASSIVA_EDIT),
                Set.of(VerificheContabilita.PASSIVA_EDIT),
                (entityId, utente, autorita, scrittura) -> {
                    if (utente == null) {
                        return false;
                    }
                    UUID tenantId = ContestoTenant.require();
                    List<Map<String, Object>> sal = jdbc.queryForList("SELECT site_id, deleted_at FROM "
                            + "subcontract_sals WHERE id = ? AND tenant_id = ?", entityId, tenantId);
                    if (sal.isEmpty()) {
                        // Il file può arrivare prima del SAL (coda offline): si accetta, la riga si verifica dopo.
                        return scrittura;
                    }
                    return sal.get(0).get("deleted_at") == null
                            && verifiche.ambito(tenantId, utente).consente((UUID) sal.get(0).get("site_id"));
                }));
    }
}
