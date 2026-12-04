package it.civilbeefy.api.accesso;

import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Ambito di nucleo, senza conoscenza di nessun dominio: «tutte» se almeno un ruolo dell'utente ha
 * {@code data_scope = 'all'} (il ruolo di sistema lo ha sempre). Come i permessi, l'ambito è l'unione dei ruoli:
 * basta un ruolo {@code all}. Con soli ruoli {@code assigned} non sa quali risorse siano assegnate (lo sa solo
 * il modulo di dominio): niente, fail-closed. Un utente senza ruoli non vede nulla. Non è tra i bean raccolti da {@link AmbitiDati}: è il ripiego.
 */
@Component
public class AmbitoDatiNucleo implements AmbitoDati {

    private final JdbcTemplate jdbc;

    public AmbitoDatiNucleo(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public boolean gestisce(String tipo) {
        return true;
    }

    @Override
    public AmbitoRisorse risorseVisibili(UUID tenantId, String utente, String tipo) {
        // Basta un ruolo «all» (unione dei ruoli, come i permessi); kind system ha sempre «all».
        int[] conti = ContestoTenant.callAs(tenantId, () -> jdbc.query("""
                SELECT count(*) AS totali, count(*) FILTER (WHERE r.kind = 'system' OR r.data_scope = 'all') AS tutte
                FROM user_roles ur
                JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = ? AND ur.user_id = ?
                """, rs -> {
            rs.next();
            return new int[] { rs.getInt("totali"), rs.getInt("tutte") };
        }, tenantId, utente));
        return conti[1] > 0 ? AmbitoRisorse.tutte() : AmbitoRisorse.nessuna();
    }
}
