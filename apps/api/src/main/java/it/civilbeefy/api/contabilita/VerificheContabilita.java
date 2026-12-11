package it.civilbeefy.api.contabilita;

import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Controlli in comune della Contabilità: permessi, ambito dei cantieri e voci WBS. Le query leggono cantieri e attività
 * del Gantt direttamente (stesso livello dominio: nessuna dipendenza Java verso il modulo cantieri, ADR 0023).
 */
@Component
class VerificheContabilita {

    static final String COSTI_VIEW = "contabilita-costi:view";
    static final String COSTI_EDIT = "contabilita-costi:edit";
    static final String PASSIVA_VIEW = "contabilita-passiva:view";
    static final String PASSIVA_EDIT = "contabilita-passiva:edit";
    static final String ATTIVA_VIEW = "contabilita-attiva:view";
    static final String ATTIVA_EDIT = "contabilita-attiva:edit";
    static final String SITUAZIONE_VIEW = "contabilita-situazione:view";
    static final String SITUAZIONE_EDIT = "contabilita-situazione:edit";
    static final String APPROVE = "accounting:approve";
    static final String TIPO_CANTIERE = "cantiere";

    private final AmbitiDati ambiti;
    private final JdbcTemplate jdbc;

    VerificheContabilita(AmbitiDati ambiti, JdbcTemplate jdbc) {
        this.ambiti = ambiti;
        this.jdbc = jdbc;
    }

    static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }

    AmbitoRisorse ambito(UUID tenantId, String utente) {
        return ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
    }

    /** Il cantiere esiste in questa azienda, non è cancellato ed è nell'ambito dell'utente; altrimenti 422. */
    void cantiereVisibile(UUID tenantId, UUID siteId, String utente) {
        Boolean esiste = siteId == null ? Boolean.FALSE : jdbc.queryForObject(
                "SELECT exists (SELECT 1 FROM sites WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL)",
                Boolean.class, siteId, tenantId);
        if (!Boolean.TRUE.equals(esiste) || !ambito(tenantId, utente).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
    }

    /** Un record esistente di un cantiere fuori dall'ambito non si vede: 404, come se non esistesse. */
    void recordVisibile(UUID tenantId, UUID siteId, String utente) {
        if (!ambito(tenantId, utente).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Non trovato");
        }
    }

    /** La voce WBS (facoltativa) è un'attività dello stesso cantiere. */
    void voceWbs(UUID tenantId, UUID siteId, UUID wbsTaskId) {
        if (wbsTaskId == null) {
            return;
        }
        Boolean esiste = jdbc.queryForObject("SELECT exists (SELECT 1 FROM site_tasks WHERE id = ? AND tenant_id = ? "
                + "AND site_id = ? AND deleted_at IS NULL)", Boolean.class, wbsTaskId, tenantId, siteId);
        if (!Boolean.TRUE.equals(esiste)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "La voce WBS non è un'attività di questo cantiere");
        }
    }
}
