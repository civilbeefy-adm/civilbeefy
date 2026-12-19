package it.civilbeefy.api.condiviso;

/**
 * La risorsa chiesta è già stata presa da qualcun altro (voce 1.16m): ad esempio un mezzo caricato offline su un
 * cantiere mentre un altro capocantiere lo aveva già caricato sul suo. Vale il primo arrivato; il client riconosce
 * questo 409 dal {@code type} e tiene la modifica «da rivedere» invece di riprovarla da solo.
 */
public class GiaImpegnatoException extends RuntimeException {

    public GiaImpegnatoException(String messaggio) {
        super(messaggio);
    }
}
