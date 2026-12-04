package it.civilbeefy.api.accesso;

/**
 * Da dove arrivano i permessi di un utente (ADR 0035, sezione 8). Si sceglie con la variabile
 * {@code SORGENTE_PERMESSI}; il valore predefinito è {@code ibrido}.
 *
 * <ul>
 *   <li>{@code CLAIM}: solo dal token, come prima dell'ADR 0035 (interruttore di ritorno);</li>
 *   <li>{@code IBRIDO}: il token continua a concedere; i permessi calcolati dal database vengono solo
 *       confrontati, e le differenze contate in una metrica;</li>
 *   <li>{@code DB}: solo il database ({@link PermessiDaDatabase}); il claim dei ruoli non concede più nulla
 *       e, se la lettura fallisce, l'utente non ha permessi.</li>
 * </ul>
 *
 * Cambiare modalità richiede solo la variabile e il riavvio: nessuna nuova release.
 */
public enum SorgentePermessi {
    CLAIM,
    IBRIDO,
    DB
}
