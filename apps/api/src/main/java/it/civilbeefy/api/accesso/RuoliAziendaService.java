package it.civilbeefy.api.accesso;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Predisposizione dei ruoli di un'azienda (ADR 0035, voce 2.2): il ruolo di sistema e i modelli standard
 * copiati in {@code tenant_roles}. Nessun altro codice legge ancora queste tabelle: i permessi effettivi
 * continuano a venire dal token (voci 2.3 e successive).
 *
 * <p>Il chiamante fissa il contesto: quello dell'azienda ({@code ContestoTenant}) oppure il worker
 * {@code platform-admin}, perché la RLS lo richiede.
 */
@Service
public class RuoliAziendaService {

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    public RuoliAziendaService(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
    }

    /**
     * Aggiunge all'azienda i ruoli che le mancano (di sistema e standard). Idempotente e solo additiva (una sola lettura se c'è già tutto; l'INSERT conserva ON CONFLICT per le partenze concorrenti): non
     * tocca i ruoli già presenti, anche se personalizzati. Restituisce i codici dei ruoli creati.
     */
    public List<String> assicuraRuoli(UUID tenantId) {
        List<String> creati = tx.execute(status -> {
            List<String> nuovi = new ArrayList<>();
            Set<String> presenti = new HashSet<>(jdbc.queryForList(
                    "SELECT code FROM tenant_roles WHERE tenant_id = ?", String.class, tenantId));
            if (!presenti.contains(ModelliRuolo.CODICE_SISTEMA) && inserisciRuolo(tenantId, ModelliRuolo.CODICE_SISTEMA, ModelliRuolo.ETICHETTA_SISTEMA, "system",
                    null, null, "all") != null) {
                nuovi.add(ModelliRuolo.CODICE_SISTEMA);
            }
            for (ModelloRuolo m : ModelliRuolo.STANDARD) {
                if (presenti.contains(m.codice())) {
                    continue;
                }
                UUID id = inserisciRuolo(tenantId, m.codice(), m.etichetta(), "standard", m.codice(), m.versione(),
                        m.ambito());
                if (id == null) {
                    continue;
                }
                nuovi.add(m.codice());
                for (String permesso : m.permessi()) {
                    jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) "
                            + "VALUES (?, ?, ?)", tenantId, id, permesso);
                }
            }
            if (!nuovi.isEmpty()) {
                registra(tenantId, nuovi);
            }
            return nuovi;
        });
        return creati == null ? List.of() : creati;
    }

    /** Inserisce il ruolo se manca; restituisce l'id, o {@code null} se esisteva già. */
    private UUID inserisciRuolo(UUID tenantId, String codice, String etichetta, String tipo, String modello,
            Integer versione, String ambito) {
        UUID id = UUID.randomUUID();
        int righe = jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind, template_code, "
                + "template_version, data_scope) VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                + "ON CONFLICT (tenant_id, code) DO NOTHING",
                id, tenantId, codice, etichetta, tipo, modello, versione, ambito);
        return righe == 0 ? null : id;
    }

    private void registra(UUID tenantId, List<String> codici) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, details) "
                    + "VALUES (?, ?, 'system', 'system', 'bootstrap', ?::jsonb)", UUID.randomUUID(), tenantId,
                    json.writeValueAsString(Map.of("created", codici)));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
