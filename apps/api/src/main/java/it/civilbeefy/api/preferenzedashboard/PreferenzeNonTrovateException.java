package it.civilbeefy.api.preferenzedashboard;

/** L'id esiste ma appartiene a un altro utente (non lo si rivela): HTTP 404. */
public class PreferenzeNonTrovateException extends RuntimeException {

    public PreferenzeNonTrovateException() {
        super("Preferenze non trovate");
    }
}
