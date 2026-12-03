package it.civilbeefy.api.contratti;

import org.springframework.http.HttpStatus;

/** Errore del modulo contratti con il suo stato HTTP (il gestore errori della console lo traduce). */
public class ContrattoException extends RuntimeException {

    private final HttpStatus status;

    public ContrattoException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }
}
