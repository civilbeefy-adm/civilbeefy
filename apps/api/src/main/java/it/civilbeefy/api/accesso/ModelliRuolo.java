package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.Set;

import it.civilbeefy.api.accesso.VociMenu.Area;

/**
 * Modelli dei ruoli standard copiati in ogni azienda alla creazione (ADR 0035, sezione 5): Proprietà, Manager,
 * Responsabile, Amministrativo, Capocantiere, Caposquadra, Operaio e Subappaltatore/Cottimista (più i due ruoli base
 * tecnici, nascosti: {@link #BASE_TECNICI}). Il ruolo di sistema («Amministratore», il primo utente fornito
 * all'azienda) non è un modello: ha tutto il catalogo, calcolato.
 *
 * <p>I permessi dei ruoli operativi sono una prima bozza, da confermare col proprietario del prodotto
 * modulo per modulo: un cambio si fa qui, con una nuova {@code versione}. Un permesso nuovo del catalogo
 * non entra mai da solo in un modello.
 */
public final class ModelliRuolo {

    /** Codice e etichetta del ruolo di sistema (oggi il ruolo {@code admin}). */
    public static final String CODICE_SISTEMA = Ruolo.ADMIN.code();
    public static final String ETICHETTA_SISTEMA = "Amministratore";

    /**
     * Ruoli base tecnici del provider di identità ({@code operator}, {@code viewer}): servono finché i permessi
     * possono arrivare dal token e al backfill (ADR 0035, sezione 8, fino alla voce 2.10). Non sono ruoli
     * dell'azienda: l'elenco dei ruoli li nasconde finché nessun utente li ha.
     */
    public static final Set<String> BASE_TECNICI = Set.of(Ruolo.OPERATOR.code(), Ruolo.VIEWER.code());

    public static final List<ModelloRuolo> STANDARD = List.of(
            // Proprietà: tutte le voci di menu in modifica e le funzioni operative. Non ha roles:manage, che per
            // impostazione ha solo il ruolo di sistema (ADR 0035, sezione 9).
            new ModelloRuolo("proprieta", 1, "Proprietà", unisci(VociMenu.tutti(), Set.of(
                    Permesso.USERS_MANAGE.code(), Permesso.NOTIFICATIONS_SEND.code(), Permesso.ASSISTANT_USE.code(),
                    Permesso.ATTACHMENTS_WRITE.code())), "all"),
            // Versione 3: le voci di menu sostituiscono i permessi site:* e management:view (modifica dove prima
            // c'era la voce). Versione 2: tolto roles:manage (era una bozza); un'azienda può concederlo al Manager
            // personalizzando il ruolo.
            new ModelloRuolo("manager", 3, "Manager", VociMenu.modifica(Area.DIREZIONE, Area.COORDINAMENTO, Area.CANTIERE),
                    "all"),
            modello("responsabile", "Responsabile", unisci(VociMenu.consultazione(Area.DIREZIONE),
                    VociMenu.modifica(Area.COORDINAMENTO, Area.CANTIERE))),
            modello("amministrativo", "Amministrativo", VociMenu.modifica(Area.DIREZIONE)),
            modello("capocantiere", "Capocantiere", unisci(VociMenu.modifica(Area.COORDINAMENTO, Area.CANTIERE),
                    Set.of(Permesso.USERS_MANAGE.code()))),
            modello("caposquadra", "Caposquadra", unisci(VociMenu.modifica(Area.LAVORO, Area.SQUADRA),
                    VociMenu.consultazione(Area.CANTIERE))),
            modello("operaio", "Operaio", unisci(VociMenu.modifica(Area.LAVORO), VociMenu.consultazione(Area.CANTIERE))),
            // Nessun permesso finché non si decide cosa può fare un subappaltatore o un cottimista.
            modello("subappaltatore", "Subappaltatore / Cottimista", Set.of()),
            // Ruoli base tecnici (vedi BASE_TECNICI), con gli stessi permessi dei ruoli base. L'operatore: versione 2,
            // le voci di menu sostituiscono i permessi site:*.
            new ModelloRuolo(Ruolo.OPERATOR.code(), 2, "Operatore", unisci(codici(Ruolo.OPERATOR),
                    Ruolo.OPERATOR.vociDiMenu()), "all"),
            new ModelloRuolo(Ruolo.VIEWER.code(), 1, "Consultazione", codici(Ruolo.VIEWER), "all"));

    private ModelliRuolo() {
    }

    /** Il modello con questo codice, se esiste nel codice di questa versione dell'applicazione. */
    public static java.util.Optional<ModelloRuolo> trova(String codice) {
        return STANDARD.stream().filter(m -> m.codice().equals(codice)).findFirst();
    }

    /** Modello alla versione corrente (2: voci di menu con «vedere» e «modificare»). */
    private static ModelloRuolo modello(String codice, String etichetta, Set<String> permessi) {
        return new ModelloRuolo(codice, 2, etichetta, permessi, "all");
    }

    private static Set<String> codici(Ruolo ruolo) {
        return ruolo.permissions().stream().map(Permesso::code).collect(java.util.stream.Collectors.toSet());
    }

    private static Set<String> unisci(Set<String> a, Set<String> b) {
        Set<String> risultato = new java.util.HashSet<>(a);
        risultato.addAll(b);
        return risultato;
    }
}
