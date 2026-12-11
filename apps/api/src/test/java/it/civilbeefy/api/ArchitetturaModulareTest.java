package it.civilbeefy.api;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.library.Architectures.layeredArchitecture;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

/**
 * Fa rispettare il monolite modulare (ADR 0023). Ogni sotto-package diretto di
 * {@code it.civilbeefy.api} è un modulo; {@code identita} (provider di identità) è al livello sicurezza.
 *
 * <p>Le dipendenze vanno solo dall'alto verso il basso:
 * <pre>
 *   orchestrazione   sincronizzazione, piattaforma, utenti, demo, dashboard, preferenzedashboard, cruscotto, registroerrori, errori, configurazione, salute
 *        ↓
 *   dominio          (vuoto nella base: i moduli di un verticale si aggiungono qui sotto,
 *                    nel layer DOMINIO)
 *        ↓
 *   trasversali      notifiche, allegati, ia, osservabilita, rilasci, contratti, economia
 *        ↓
 *   sicurezza        accesso, licenze, identita
 *        ↓
 *   fondamenta       tenant, condiviso
 * </pre>
 * Un modulo che ha bisogno di reagire a un altro dello stesso livello o di uno superiore non lo
 * chiama: pubblica un evento (vedi {@code UtenteRegistrato}).
 *
 * <p>Test puro (nessun contesto Spring, nessun database): gira in pochi secondi.
 */
@AnalyzeClasses(packages = "it.civilbeefy.api", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitetturaModulareTest {

    private static final String ORCHESTRAZIONE = "Orchestrazione";
    private static final String DOMINIO = "Dominio";
    private static final String TRASVERSALI = "Trasversali";
    private static final String SICUREZZA = "Sicurezza";
    private static final String FONDAMENTA = "Fondamenta";

    @ArchTest
    static final ArchRule nessun_ciclo_tra_i_moduli = slices()
            .matching("it.civilbeefy.api.(*)..")
            .should().beFreeOfCycles();

    @ArchTest
    static final ArchRule le_dipendenze_vanno_solo_verso_il_basso = layeredArchitecture()
            .consideringOnlyDependenciesInLayers()
            .layer(ORCHESTRAZIONE).definedBy(
                    "it.civilbeefy.api.sincronizzazione..", "it.civilbeefy.api.piattaforma..",
                    "it.civilbeefy.api.demo..", "it.civilbeefy.api.errori..",
                    "it.civilbeefy.api.configurazione..", "it.civilbeefy.api.salute..", "it.civilbeefy.api.utenti..",
                    "it.civilbeefy.api.dashboard..", "it.civilbeefy.api.registroerrori..",
                    "it.civilbeefy.api.preferenzedashboard..", "it.civilbeefy.api.cruscotto..")
            // Nessun modulo di dominio nella base: ogni nuovo modulo (es. "ordini") si aggiunge alla lista.
            // Il layer è opzionale, così il test regge anche finché è vuoto.
            .optionalLayer(DOMINIO).definedBy("it.civilbeefy.api.dominio_segnaposto..")
            .layer(TRASVERSALI).definedBy(
                    "it.civilbeefy.api.notifiche..", "it.civilbeefy.api.allegati..",
                    "it.civilbeefy.api.ia..", "it.civilbeefy.api.osservabilita..",
                    "it.civilbeefy.api.rilasci..", "it.civilbeefy.api.contratti..", "it.civilbeefy.api.economia..")
            .layer(SICUREZZA).definedBy("it.civilbeefy.api.accesso..", "it.civilbeefy.api.licenze..",
                    "it.civilbeefy.api.identita..")
            .layer(FONDAMENTA).definedBy("it.civilbeefy.api.tenant..", "it.civilbeefy.api.condiviso..")
            .whereLayer(ORCHESTRAZIONE).mayNotBeAccessedByAnyLayer()
            .whereLayer(DOMINIO).mayOnlyBeAccessedByLayers(ORCHESTRAZIONE)
            .whereLayer(TRASVERSALI).mayOnlyBeAccessedByLayers(DOMINIO, ORCHESTRAZIONE)
            .whereLayer(SICUREZZA).mayOnlyBeAccessedByLayers(TRASVERSALI, DOMINIO, ORCHESTRAZIONE);
}
