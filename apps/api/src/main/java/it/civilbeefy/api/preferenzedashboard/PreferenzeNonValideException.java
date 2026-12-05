package it.civilbeefy.api.preferenzedashboard;

/** Layout non valido o troppo grande: HTTP 400. */
public class PreferenzeNonValideException extends RuntimeException {

    public PreferenzeNonValideException(String message) {
        super(message);
    }
}
