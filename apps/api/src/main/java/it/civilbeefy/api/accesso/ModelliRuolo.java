package it.civilbeefy.api.accesso;

import java.util.List;

/**
 * Modelli dei ruoli standard copiati in ogni azienda alla creazione (ADR 0035, sezione 5). Il ruolo di
 * sistema non è un modello: ha tutto il catalogo, calcolato.
 *
 * <p>I permessi dei ruoli operativi sono una prima bozza, da confermare col proprietario del prodotto
 * modulo per modulo: un cambio si fa qui, con una nuova {@code versione}. Un permesso nuovo del catalogo
 * non entra mai da solo in un modello.
 */
public final class ModelliRuolo {

    /** Codice e etichetta del ruolo di sistema (oggi il ruolo {@code admin}). */
    public static final String CODICE_SISTEMA = Ruolo.ADMIN.code();
    public static final String ETICHETTA_SISTEMA = "Amministratore";

    public static final List<ModelloRuolo> STANDARD = List.of(
            // I ruoli già esistenti diventano i primi modelli, con gli stessi permessi di oggi.
            new ModelloRuolo(Ruolo.OPERATOR.code(), 1, "Operatore",
                    codici(Ruolo.OPERATOR), "all"),
            new ModelloRuolo(Ruolo.VIEWER.code(), 1, "Consultazione", codici(Ruolo.VIEWER), "all"),
            ModelloRuolo.di("manager", "Manager", Permesso.MANAGEMENT_VIEW, Permesso.SITE_COORDINATE,
                    Permesso.SITE_VIEW, Permesso.ROLES_MANAGE),
            ModelloRuolo.di("amministrativo", "Amministrativo", Permesso.MANAGEMENT_VIEW),
            ModelloRuolo.di("responsabile", "Responsabile", Permesso.MANAGEMENT_VIEW, Permesso.SITE_COORDINATE,
                    Permesso.SITE_VIEW),
            ModelloRuolo.di("capocantiere", "Capocantiere", Permesso.SITE_COORDINATE, Permesso.SITE_VIEW,
                    Permesso.USERS_MANAGE),
            ModelloRuolo.di("caposquadra", "Caposquadra", Permesso.SITE_WORK, Permesso.SITE_VIEW,
                    Permesso.SITE_TEAM),
            ModelloRuolo.di("operaio", "Operaio", Permesso.SITE_WORK, Permesso.SITE_VIEW),
            // Nessun permesso finché non si decide cosa può fare un subappaltatore.
            ModelloRuolo.di("subappaltatore", "Subappaltatore"));

    private ModelliRuolo() {
    }

    private static java.util.Set<String> codici(Ruolo ruolo) {
        return ruolo.permissions().stream().map(Permesso::code).collect(java.util.stream.Collectors.toSet());
    }
}
