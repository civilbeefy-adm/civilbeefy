package it.civilbeefy.api.accesso;

/** I permessi dell'utente non si sono potuti leggere dal database (sorgente {@code db}): niente permessi. */
public class PermessiNonDisponibiliException extends RuntimeException {

    public PermessiNonDisponibiliException(Throwable causa) {
        super("Permessi temporaneamente non disponibili", causa);
    }
}
