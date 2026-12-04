package it.civilbeefy.api.accesso;

import java.util.Set;
import java.util.regex.Pattern;

/**
 * Un permesso del catalogo (ADR 0035). Il codice ha la forma {@code <modulo>:<azione>} ed è il contratto con
 * i client: una volta pubblicato non cambia.
 *
 * @param codice            codice del permesso, la stessa stringa di {@code @PreAuthorize("hasAuthority('…')")}
 * @param modulo            modulo che lo possiede, per raggruppare l'editor dei ruoli
 * @param livello           livello indicativo (vedere, modificare, approvare, gestire)
 * @param etichetta         testo italiano mostrato nell'editor dei ruoli
 * @param implica           permessi che l'editor concede insieme a questo (es. modificare implica vedere);
 *                          non è una gerarchia calcolata in lettura: l'editor li salva tutti esplicitamente
 * @param ambitoApplicabile {@code true} se ha senso limitarlo alle risorse assegnate (ambito sui dati)
 * @param soloInterfaccia   {@code true} se nessun endpoint lo controlla (decide solo cosa mostra il menu)
 */
public record DefinizionePermesso(String codice, String modulo, LivelloPermesso livello, String etichetta,
        Set<String> implica, boolean ambitoApplicabile, boolean soloInterfaccia) {

    private static final Pattern CODICE = Pattern.compile("[a-z][a-z0-9-]*:[a-z][a-z0-9-]*");

    public DefinizionePermesso {
        if (codice == null || !CODICE.matcher(codice).matches()) {
            throw new IllegalArgumentException("Codice permesso non valido: " + codice);
        }
        if (modulo == null || modulo.isBlank() || livello == null || etichetta == null || etichetta.isBlank()) {
            throw new IllegalArgumentException("Definizione incompleta per il permesso " + codice);
        }
        implica = implica == null ? Set.of() : Set.copyOf(implica);
    }

    /** Permesso controllato da almeno un endpoint, senza ambito e senza implicazioni. */
    public static DefinizionePermesso di(String codice, String modulo, LivelloPermesso livello, String etichetta) {
        return new DefinizionePermesso(codice, modulo, livello, etichetta, Set.of(), false, false);
    }

    public DefinizionePermesso implicando(String... codici) {
        return new DefinizionePermesso(codice, modulo, livello, etichetta, Set.of(codici), ambitoApplicabile,
                soloInterfaccia);
    }

    public DefinizionePermesso conAmbito() {
        return new DefinizionePermesso(codice, modulo, livello, etichetta, implica, true, soloInterfaccia);
    }

    public DefinizionePermesso soloPerInterfaccia() {
        return new DefinizionePermesso(codice, modulo, livello, etichetta, implica, ambitoApplicabile, true);
    }
}
