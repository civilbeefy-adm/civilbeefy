package it.civilbeefy.api.economia;

import org.springframework.http.HttpStatus;

/** Errore del modulo economia con il suo stato HTTP (il gestore errori della console lo traduce). */
public class EconomiaException extends RuntimeException {

    private final HttpStatus status;

    public EconomiaException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }
}
