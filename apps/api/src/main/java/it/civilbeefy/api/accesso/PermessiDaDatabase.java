package it.civilbeefy.api.accesso;

import java.util.UUID;

import io.micrometer.core.instrument.MeterRegistry;
import it.civilbeefy.api.accesso.PermessiEffettiviService.PermessiUtente;
import it.civilbeefy.api.tenant.TenantProperties;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

/**
 * Lettura dei permessi di un token con la sorgente {@code db} (ADR 0035, voce 2.9): il claim dei ruoli non
 * conta, vale solo ciò che il database assegna a {@code (azienda, sub)}. Senza azienda valida o senza
 * {@code sub} l'utente non ha nulla. Se la lettura fallisce lancia {@link PermessiNonDisponibiliException}
 * (fail-closed: nessun valore scaduto, la cache di {@link PermessiEffettiviService} non conserva gli errori).
 *
 * <p>Metrica: {@code civilbeefy.permessi.letture_fallite}.
 */
@Component
public class PermessiDaDatabase {

    private final PermessiEffettiviService servizio;
    private final TenantProperties tenant;
    private final MeterRegistry metriche;

    public PermessiDaDatabase(PermessiEffettiviService servizio, TenantProperties tenant, MeterRegistry metriche) {
        this.servizio = servizio;
        this.tenant = tenant;
        this.metriche = metriche;
    }

    public PermessiUtente leggi(Jwt jwt) {
        UUID tenantId;
        try {
            tenantId = UUID.fromString(jwt.getClaimAsString(tenant.tenantClaim()));
        } catch (RuntimeException e) {
            return PermessiUtente.VUOTO;
        }
        if (jwt.getSubject() == null) {
            return PermessiUtente.VUOTO;
        }
        try {
            return servizio.profilo(tenantId, jwt.getSubject());
        } catch (RuntimeException e) {
            metriche.counter("civilbeefy.permessi.letture_fallite").increment();
            throw new PermessiNonDisponibiliException(e);
        }
    }
}
