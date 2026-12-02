package it.civilbeefy.api.condiviso;

/**
 * Il client ha scritto a partire da una versione del record che non è più quella del server
 * (roadmap 1.5, ADR 0029). Porta lo stato attuale del server, così il client può mostrarlo e
 * lasciare all'utente la scelta.
 */
public class ConflittoVersioneException extends RuntimeException {

    private final transient Object attuale;

    public ConflittoVersioneException(Object attuale) {
        super("Il record è stato modificato da un altro utente dopo l'ultima sincronizzazione");
        this.attuale = attuale;
    }

    /** Rappresentazione API (DTO) del record così com'è ora sul server. */
    public Object getAttuale() {
        return attuale;
    }
}
