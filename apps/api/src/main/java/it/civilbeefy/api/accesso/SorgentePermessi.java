package it.civilbeefy.api.accesso;

/**
 * Da dove arrivano i permessi di un utente (ADR 0035, sezione 8, passi 3 e 4).
 *
 * <ul>
 *   <li>{@code CLAIM}: solo dal token, come prima dell'ADR 0035 (interruttore di ritorno);</li>
 *   <li>{@code IBRIDO}: il token continua a concedere; i permessi calcolati dal database vengono solo
 *       confrontati, e le differenze contate in una metrica.</li>
 * </ul>
 *
 * La sorgente {@code db} (solo database) arriva con la voce 2.9 della roadmap.
 */
public enum SorgentePermessi {
    CLAIM,
    IBRIDO
}
