package it.civilbeefy.api.condiviso;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Legge l'header {@code If-Match} di un {@code PUT} come numero di versione del record
 * ({@code "3"} o {@code 3}). L'header è facoltativo: senza, vale l'ultima scrittura (ADR 0018),
 * così i client già installati continuano a funzionare.
 */
public final class VersioneAttesa {

    private VersioneAttesa() {
    }

    /** @return la versione attesa, oppure {@code null} se l'header manca. */
    public static Long daIfMatch(String ifMatch) {
        if (ifMatch == null || ifMatch.isBlank()) {
            return null;
        }
        String valore = ifMatch.trim();
        if (valore.startsWith("W/")) {
            valore = valore.substring(2);
        }
        if (valore.length() >= 2 && valore.startsWith("\"") && valore.endsWith("\"")) {
            valore = valore.substring(1, valore.length() - 1);
        }
        try {
            long versione = Long.parseLong(valore);
            if (versione < 0) {
                throw new NumberFormatException();
            }
            return versione;
        } catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "If-Match deve essere un numero di versione");
        }
    }
}
