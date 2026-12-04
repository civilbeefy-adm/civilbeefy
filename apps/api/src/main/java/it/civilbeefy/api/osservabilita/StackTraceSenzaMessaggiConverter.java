package it.civilbeefy.api.osservabilita;

import ch.qos.logback.classic.pattern.ThrowableHandlingConverter;
import ch.qos.logback.classic.spi.ILoggingEvent;

/**
 * Stack trace dei log JSON senza i messaggi delle eccezioni (privacy, ADR 0037): i messaggi possono
 * contenere dati personali (violazioni di vincoli del database con il valore inserito, indirizzi email
 * rifiutati dall'SMTP) e i log finiscono in un archivio con ricerca. Restano classi, metodi e righe, con
 * le cause: bastano a trovare il punto, e {@code request_id} lega il log alla richiesta.
 * Stessa regola già applicata alla tabella degli errori della console ({@link SanificatoreLog}).
 */
public class StackTraceSenzaMessaggiConverter extends ThrowableHandlingConverter {

    @Override
    public String convert(ILoggingEvent event) {
        String stack = SanificatoreLog.stackTrace(event.getThrowableProxy());
        return stack == null ? "" : stack;
    }
}
