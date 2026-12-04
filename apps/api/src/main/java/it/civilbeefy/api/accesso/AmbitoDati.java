package it.civilbeefy.api.accesso;

import java.util.UUID;

/**
 * Contratto dell'ambito dei dati (ADR 0035, sezione 7): per un utente e un tipo di risorsa dice se vede
 * «tutte» le risorse dell'azienda o solo un insieme di id. Ogni modulo di dominio con risorse assegnabili
 * (es. i cantieri) pubblica un bean che implementa questa interfaccia, raccolto da {@link AmbitiDati} come
 * i {@link ContributoCatalogo}; senza un bean per il tipo vale {@link AmbitoDatiNucleo}.
 *
 * <p>È un contratto di visibilità, non di autorizzazione: il permesso e il piano dell'azienda si controllano
 * comunque prima. La prima applicazione sui dati arriva col modulo cantieri.
 */
public interface AmbitoDati {

    /** {@code true} se questa implementazione governa il tipo di risorsa (es. {@code "cantiere"}). */
    boolean gestisce(String tipo);

    /** Risorse del tipo visibili all'utente nell'azienda. Mai {@code null}. */
    AmbitoRisorse risorseVisibili(UUID tenantId, String utente, String tipo);
}
