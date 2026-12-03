package it.civilbeefy.api.osservabilita;

import java.time.Instant;
import java.util.UUID;

/** Un log WARN/ERROR già ripulito (nessun valore, nessun messaggio di eccezione), pronto da salvare. */
record ErroreRegistrato(Instant occurredAt, String level, String logger, String messageTemplate,
                        String exceptionClass, String stackTrace, String fingerprint, UUID tenantId,
                        String requestId) {
}
