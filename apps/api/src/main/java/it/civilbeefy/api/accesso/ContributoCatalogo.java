package it.civilbeefy.api.accesso;

import java.util.List;

/**
 * Contratto con cui un modulo pubblica i propri permessi nel catalogo (ADR 0035). Si implementa con un bean
 * ({@code @Component}) nel pacchetto del modulo: {@link CatalogoPermessi} raccoglie tutti i contributi, quindi
 * un modulo nuovo aggiunge i suoi permessi senza toccare {@code accesso/} né i ruoli esistenti.
 */
public interface ContributoCatalogo {

    List<DefinizionePermesso> permessi();
}
