package it.civilbeefy.api.identita;

/** Errore del provider di identità. {@link #kind} decide la risposta HTTP. */
public class AmministrazioneIdentitaException extends RuntimeException {

    public enum Kind {
        /** Utente inesistente o di un'altra azienda. */
        NOT_FOUND,
        /** Nome utente o email già in uso. */
        CONFLICT,
        /** Richiesta non valida: nome di ruolo di un'altra azienda o ruolo inesistente. */
        INVALID,
        /** Provider non raggiungibile o non configurato. */
        UNAVAILABLE
    }

    private final Kind kind;

    public AmministrazioneIdentitaException(Kind kind, String message) {
        super(message);
        this.kind = kind;
    }

    public AmministrazioneIdentitaException(Kind kind, String message, Throwable cause) {
        super(message, cause);
        this.kind = kind;
    }

    public Kind kind() {
        return kind;
    }
}
