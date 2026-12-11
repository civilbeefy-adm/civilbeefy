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
 * Allegati della contabilità attiva ({@code entityType = active_documents}: SAL, fatture, liste, riserve, accordi) e
 * della situazione ({@code site_statement_items}: una riga scritta a mano oppure una voce intera, come A1 o P1, con l'id
 * di {@code site_statements.item_ids}). Oltre a {@code attachments:read/write} servono i permessi della pagina, il
 * record deve stare in un cantiere nell'ambito dell'utente e, nell'attiva, essere di un tipo che l'utente vede.
 */
@Configuration
class AllegatiAttivaSituazioneConfig {

    static final String ATTIVA = "active_documents";
    static final String SITUAZIONE = "site_statement_items";

    AllegatiAttivaSituazioneConfig(VerificheContabilita verifiche, JdbcTemplate jdbc) {
        PermessiEntitaDominio.registra(ATTIVA, new PermessiEntita(
                Set.of(VerificheContabilita.ATTIVA_VIEW, VerificheContabilita.ATTIVA_EDIT),
                Set.of(VerificheContabilita.ATTIVA_EDIT),
                (entityId, utente, autorita, scrittura) -> {
                    if (utente == null) {
                        return false;
                    }
                    UUID tenantId = ContestoTenant.require();
                    List<Map<String, Object>> doc = jdbc.queryForList("SELECT site_id, kind, deleted_at FROM "
                            + "active_documents WHERE id = ? AND tenant_id = ?", entityId, tenantId);
                    if (doc.isEmpty()) {
                        // Il file può arrivare prima del documento (coda offline): si accetta, la riga si verifica dopo.
                        return scrittura;
                    }
                    Map<String, Object> d = doc.get(0);
                    return d.get("deleted_at") == null
                            && (autorita.contains(VerificheContabilita.APPROVE)
                                    || DocumentoAttivoService.TIPI_CAPOCANTIERE.contains((String) d.get("kind")))
                            && verifiche.ambito(tenantId, utente).consente((UUID) d.get("site_id"));
                }));
        PermessiEntitaDominio.registra(SITUAZIONE, new PermessiEntita(
                Set.of(VerificheContabilita.SITUAZIONE_VIEW, VerificheContabilita.SITUAZIONE_EDIT),
                Set.of(VerificheContabilita.SITUAZIONE_EDIT),
                (entityId, utente, autorita, scrittura) -> {
                    if (utente == null) {
                        return false;
                    }
                    UUID tenantId = ContestoTenant.require();
                    List<Map<String, Object>> sit = jdbc.queryForList("""
                            SELECT s.site_id, s.deleted_at FROM site_statements s
                            WHERE s.tenant_id = ?
                              AND (EXISTS (SELECT 1 FROM site_statement_rows r
                                           WHERE r.tenant_id = s.tenant_id AND r.statement_id = s.id AND r.id = ?)
                                   OR EXISTS (SELECT 1 FROM jsonb_each_text(s.item_ids) v WHERE v.value = ?::text))
                            """, tenantId, entityId, entityId.toString());
                    if (sit.isEmpty()) {
                        return scrittura;
                    }
                    return sit.get(0).get("deleted_at") == null
                            && verifiche.ambito(tenantId, utente).consente((UUID) sit.get(0).get("site_id"));
                }));
    }
}
