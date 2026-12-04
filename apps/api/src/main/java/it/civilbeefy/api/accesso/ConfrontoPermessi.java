package it.civilbeefy.api.accesso;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import io.micrometer.core.instrument.MeterRegistry;
import it.civilbeefy.api.tenant.TenantProperties;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

/**
 * Modalità {@code ibrido} (ADR 0035, voce 2.3): confronta i permessi del token con quelli calcolati dal
 * database e conta le differenze. Non concede e non toglie nulla, e un errore di lettura non fa mai fallire
 * l'autenticazione: si conta e basta.
 *
 * <p>Metriche (nessun dato personale nelle etichette): {@code civilbeefy.permessi.differenze{lato}} con
 * {@code solo_token} o {@code solo_database}, {@code civilbeefy.permessi.letture_fallite} e
 * {@code civilbeefy.permessi.confronti}.
 */
@Component
public class ConfrontoPermessi {

    private final PermessiEffettiviService servizio;
    private final TenantProperties tenant;
    private final SicurezzaProperties sicurezza;
    private final MeterRegistry metriche;

    public ConfrontoPermessi(PermessiEffettiviService servizio, TenantProperties tenant,
            SicurezzaProperties sicurezza, MeterRegistry metriche) {
        this.servizio = servizio;
        this.tenant = tenant;
        this.sicurezza = sicurezza;
        this.metriche = metriche;
    }

    /** Confronta e registra; non lancia mai. {@code daToken} sono i codici concessi dal token. */
    public void confronta(Jwt jwt, Set<String> daToken) {
        if (sicurezza.sorgentePermessi() != SorgentePermessi.IBRIDO || jwt.getSubject() == null) {
            return;
        }
        UUID tenantId;
        try {
            tenantId = UUID.fromString(jwt.getClaimAsString(tenant.tenantClaim()));
        } catch (RuntimeException e) {
            return;
        }
        try {
            Set<String> daDatabase = servizio.permessi(tenantId, jwt.getSubject());
            metriche.counter("civilbeefy.permessi.confronti").increment();
            conta("solo_token", daToken, daDatabase);
            conta("solo_database", daDatabase, daToken);
        } catch (RuntimeException e) {
            metriche.counter("civilbeefy.permessi.letture_fallite").increment();
        }
    }

    private void conta(String lato, Set<String> insieme, Set<String> altro) {
        Set<String> differenza = new HashSet<>(insieme);
        differenza.removeAll(altro);
        if (!differenza.isEmpty()) {
            metriche.counter("civilbeefy.permessi.differenze", "lato", lato).increment(differenza.size());
        }
    }
}
