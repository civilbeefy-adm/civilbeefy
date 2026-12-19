package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.Set;

import it.civilbeefy.api.accesso.VociMenu.Area;

/**
 * Modelli dei ruoli standard copiati in ogni azienda alla creazione (ADR 0035, sezione 5): Proprietà, Manager,
 * Amministrativo, Capocantiere, Caposquadra, Operaio e Subappaltatore/Cottimista. Il ruolo di sistema («Amministratore», il primo utente fornito
 * all'azienda) non è un modello: ha tutto il catalogo, calcolato.
 *
 * <p>I permessi dei ruoli operativi sono una prima bozza, da confermare col proprietario del prodotto
 * modulo per modulo: un cambio si fa qui, con una nuova {@code versione}. Un permesso nuovo del catalogo
 * non entra mai da solo in un modello.
 */
public final class ModelliRuolo {

    /** Codice e etichetta del ruolo di sistema (il ruolo {@code admin}). */
    public static final String CODICE_SISTEMA = "admin";
    public static final String ETICHETTA_SISTEMA = "Amministratore di Sistema";

    /**
     * Livello gerarchico predefinito (0 = in cima), usato finché l'azienda non ha ordinato i ruoli dalla pagina dei
     * Ruoli. Più ruoli possono stare allo stesso livello (Operaio e Subappaltatore / Cottimista). Il ruolo di sistema
     * non fa parte della gerarchia: ha tutto il catalogo e non dipende da nessuno.
     */
    private static final java.util.Map<String, Integer> LIVELLI = java.util.Map.of(
            "proprieta", 0, "amministrativo", 1, "manager", 2, "capocantiere", 3, "caposquadra", 4, "operaio", 5,
            "subappaltatore", 5);

    /** Livello dei ruoli personalizzati e dei modelli non più in catalogo, finché non li si colloca. */
    public static final int LIVELLO_BASE = 5;

    /** Livello massimo ammesso (vincolo della colonna {@code hierarchy_level}). */
    public static final int LIVELLO_MASSIMO = 19;

    /** Livello predefinito di un ruolo: dal codice del modello, altrimenti quello di base. */
    public static int livelloPredefinito(String codiceModelloOSistema) {
        return codiceModelloOSistema == null ? LIVELLO_BASE : LIVELLI.getOrDefault(codiceModelloOSistema, LIVELLO_BASE);
    }

    /** Confermare e sbloccare i documenti della Contabilità, segnare pagamenti e incassi (voce 1.17b, ADR 0049). */
    private static final String APPROVA_CONTABILITA = "accounting:approve";

    /** Aprire e vedere le proprie segnalazioni sulle attrezzature (voce 1.16b). */
    private static final Set<String> SEGNALA = Set.of("attrezzature-segnalazioni:view");

    /** Segnare le ore dei mezzi nel registro delle ore (voce 1.16c, decisione di Alex del 14/12/2026). */
    private static final Set<String> ORE_MEZZI = Set.of("attrezzature-ore:edit");
    /** Oggi e Rapportino, in sola lettura: le due voci della barra in basso sul telefono (voce 4.7c). */
    private static final Set<String> BARRA_TELEFONO = Set.of("home-oggi:view", "rapportini-giorno:view");

    /** Registrare carichi e rifornimenti di gasolio, senza prezzi (voce 1.16d, decisione di Alex del 14/12/2026). */
    private static final Set<String> GASOLIO = Set.of("attrezzature-gasolio:view", "attrezzature-gasolio:edit");

    /** Inserire il prezzo al litro dei carichi di gasolio (voce 1.16d): Amministrativo, Manager e Proprietà. */
    private static final String PREZZO_GASOLIO = "fuel:price";

    /** Correggere o cancellare un carico di gasolio con il prezzo (risposta 4 di Alex del 15/12/2026): Capocantiere. */
    private static final String CORREGGE_GASOLIO = "fuel:correct";

    /** Confermare o correggere le ore dei mezzi scritte dal caposquadra (voce 1.16g, decisione 20 di Alex). */
    private static final String APPROVA_ORE_MEZZI = "equipment-hours:approve";

    /** Ufficio approvvigionamenti: lavora le richieste di offerta (voce 1.18b, decisione 1 di Alex del 18/12/2026). */
    private static final String UFFICIO_ACQUISTI = "quote-requests:manage";

    /** Chiedere un'offerta: solo il capocantiere (decisione 2); l'ufficio la lavora e non la crea. */
    private static final String CHIEDE_OFFERTA = "fornitori-offerte:edit";

    /** Voce «Richieste di offerta»: caposquadra e operaio non la vedono (docs/moduli/fornitori.md). */
    private static final String VEDE_OFFERTE = "fornitori-offerte:view";

    public static final List<ModelloRuolo> STANDARD = List.of(
            // Proprietà: tutte le voci di menu in modifica e le funzioni operative. Non ha roles:manage, che per
            // impostazione ha solo il ruolo di sistema (ADR 0035, sezione 9).
            // Versione 2: aggiunto company:manage (dati anagrafici dell'azienda).
            // Versione 3: aggiunto accounting:approve (lucchetto della Contabilità, voce 1.17b).
            // Versione 4: voce «Situazione cantiere» (voce 1.17d).
            // Versione 5: prezzo del gasolio (fuel:price, voce 1.16d).
            // Versione 6 (proprietà), 8 (manager) e 9 (capocantiere): confermano le ore dei mezzi scritte dal
            // caposquadra (equipment-hours:approve, voce 1.16g).
            // Versione 7 (proprietà), 9 (manager) e 10 (amministrativo): ufficio approvvigionamenti
            // (quote-requests:manage) senza creare richieste di offerta, che fa solo il capocantiere (voce 1.18b,
            // decisioni 1 e 2 di Alex).
            new ModelloRuolo("proprieta", 7, "Proprietà", senza(unisci(VociMenu.tutti(), Set.of(
                    Permesso.USERS_MANAGE.code(), Permesso.NOTIFICATIONS_SEND.code(), Permesso.ASSISTANT_USE.code(),
                    Permesso.ATTACHMENTS_WRITE.code(), Permesso.COMPANY_MANAGE.code(), APPROVA_CONTABILITA,
                    PREZZO_GASOLIO, APPROVA_ORE_MEZZI, UFFICIO_ACQUISTI)), CHIEDE_OFFERTA), "all"),
            // Versione 3: le voci di menu sostituiscono i permessi site:* e management:view (modifica dove prima
            // c'era la voce). Versione 2: tolto roles:manage (era una bozza); un'azienda può concederlo al Manager
            // personalizzando il ruolo.
            // Versione 4 (manager) e 3 (ruoli di cantiere): foto e allegati (attachments:read/write), per le foto
            // delle attività sulle ore (voce 1.12d). Versione 3 del manager: le voci di menu sostituiscono i permessi
            // site:* e management:view (modifica dove prima c'era la voce). Versione 2: tolto roles:manage (era una
            // bozza); un'azienda può concederlo al Manager personalizzando il ruolo.
            // Versione 5 (manager): accounting:approve, conferma e sblocca i SAL e segna i pagamenti (voce 1.17b).
            // Versione 6 (manager): voce «Situazione cantiere» (voce 1.17d).
            // Versione 7 (manager e amministrativo): prezzo del gasolio (fuel:price, decisione di Alex, voce 1.16d).
            new ModelloRuolo("manager", 9, "Manager", senza(unisci(conAllegati(VociMenu.modifica(Area.DIREZIONE,
                    Area.COORDINAMENTO, Area.CANTIERE)), Set.of(APPROVA_CONTABILITA, PREZZO_GASOLIO,
                    APPROVA_ORE_MEZZI, UFFICIO_ACQUISTI)), CHIEDE_OFFERTA), "all"),
            // Versione 3 (amministrativo): DDT ed elenco materiali in sola lettura, con le foto dei DDT, per
            // controllare le fatture (decisione di Alex, voce 1.14a); un'azienda può dargli la modifica dai Ruoli.
            // Versione 4 (amministrativo): parco, inventario e noleggi delle attrezzature in sola lettura, con i costi
            // (decisione di Alex, voce 1.16a).
            // Versione 5 (amministrativo): accounting:approve e caricamento degli allegati (registri e fatture dei SAL),
            // tutta la Contabilità in modifica (decisione di Alex, domanda C2 della voce 1.17).
            // Versione 6 (amministrativo): voce «Situazione cantiere» (voce 1.17d).
            // Versione 7 (amministrativo): prezzo del gasolio (fuel:price, voce 1.16d).
            // Versione 8 (amministrativo): gestisce l'elenco personale con i costi orari e vede il costo delle ore
            // della settimana (maestranze-elenco:view/edit); consulta l'elenco dei cantieri per scegliere il cantiere
            // e impegnarvi le persone (decisione di Alex del 12/12/2026, punto 5, voce 1.12h).
            // Versione 9 (amministrativo): Indagine di mercato, elenco delle aziende in modifica (fornitori-indagine,
            // docs/moduli/fornitori.md, voce 1.18a).
            new ModelloRuolo("amministrativo", 10, "Amministrativo", unisci(VociMenu.modifica(Area.DIREZIONE),
                    Set.of("materiali-ddt:view", "materiali-elenco:view", Permesso.ATTACHMENTS_READ.code(),
                            Permesso.ATTACHMENTS_WRITE.code(), "attrezzature-parco:view",
                            "attrezzature-inventario:view", "attrezzature-noleggi:view", APPROVA_CONTABILITA,
                            "attrezzature-gasolio:view", PREZZO_GASOLIO, "maestranze-elenco:view",
                            "maestranze-elenco:edit", "cantieri-elenco:view", "fornitori-indagine:view",
                            "fornitori-indagine:edit", VEDE_OFFERTE, UFFICIO_ACQUISTI)),
                    "all"),
            // Versione 4 (capocantiere): il parco di proprietà lo modificano solo Manager e Proprietà; il capocantiere
            // lo consulta e carica o rilascia i mezzi sui suoi cantieri dall'inventario (decisione di Alex, voce 1.16a).
            // Versione 5 (capocantiere): prepara i SAL dei subappaltatori dei suoi cantieri (contabilità passiva), senza
            // confermarli né segnare i pagamenti (domanda C2 della voce 1.17).
            // Versione 6 (capocantiere): prepara SAL e liste in economia della contabilità attiva dei suoi cantieri (le
            // fatture, le riserve, gli accordi e gli incassi restano alla direzione: domanda C2, voce 1.17c).
            // Versione 7 (capocantiere): corregge o cancella i carichi di gasolio che hanno già il prezzo, senza
            // inserirlo (fuel:correct, risposta 4 di Alex del 15/12/2026, voce 1.16d).
            // Versione 8 (capocantiere), 8 (caposquadra) e 7 (operaio): ambito «assegnati», vedono solo i cantieri di
            // cui sono responsabili o su cui è impegnata la loro scheda in Maestranze (AmbitoCantieri). Il capocantiere
            // non crea né cancella cantieri (cantieri-elenco:edit): li crea chi sta sopra e lo nomina (richiesta di
            // Jorge del 17/12/2026, voce 1.9).
            new ModelloRuolo("capocantiere", 9, "Capocantiere", conAllegati(senza(unisci(
                    VociMenu.modifica(Area.COORDINAMENTO, Area.CANTIERE), Set.of(Permesso.USERS_MANAGE.code(),
                            "contabilita-passiva:view", "contabilita-passiva:edit", "contabilita-attiva:view",
                            "contabilita-attiva:edit", CORREGGE_GASOLIO, APPROVA_ORE_MEZZI)),
                    "attrezzature-parco:edit", "cantieri-elenco:edit")), "assigned"),
            // Versione 4 (caposquadra e operaio): il rapportino del giorno passa all'area COORDINAMENTO, quindi non lo
            // vedono più (come nella Beta: le lavorazioni le scrivono nelle ore, voce 1.13a).
            // Versione 5 (caposquadra e operaio): «Segnala un problema» sulle attrezzature dal telefono (voce 1.16b).
            // Versione 6 (caposquadra): segna le ore dei mezzi del cantiere nel registro delle ore (voce 1.16c).
            // Versione 7 (caposquadra) e 6 (operaio): registrano carichi e rifornimenti di gasolio, senza prezzi
            // (decisione di Alex del 14/12/2026, voce 1.16d).
            // Versione 9 (caposquadra): vede Oggi e il rapportino del giorno, per la barra in basso sul telefono (voce 4.7c).
            // Né lui né l'operaio vedono le richieste di offerta (voce 1.18b, decisione 2).
            new ModelloRuolo("caposquadra", 9, "Caposquadra", conAllegati(senza(unisci(unisci(VociMenu.modifica(Area.LAVORO,
                    Area.SQUADRA), VociMenu.consultazione(Area.CANTIERE)), unisci(unisci(SEGNALA, ORE_MEZZI),
                    unisci(GASOLIO, BARRA_TELEFONO))), VEDE_OFFERTE)), "assigned"),
            new ModelloRuolo("operaio", 7, "Operaio", conAllegati(senza(unisci(unisci(VociMenu.modifica(Area.LAVORO),
                    VociMenu.consultazione(Area.CANTIERE)), unisci(SEGNALA, GASOLIO)), VEDE_OFFERTE)), "assigned"),
            // Nessun permesso finché non si decide cosa può fare un subappaltatore o un cottimista.
            modello("subappaltatore", "Subappaltatore / Cottimista", Set.of()));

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

    /** Foto e allegati: chi lavora in cantiere fotografa le attività (le regole di riga le decide ogni modulo). */
    private static Set<String> conAllegati(Set<String> permessi) {
        return unisci(permessi, Set.of(Permesso.ATTACHMENTS_READ.code(), Permesso.ATTACHMENTS_WRITE.code()));
    }

    private static Set<String> senza(Set<String> permessi, String... tolti) {
        Set<String> risultato = new java.util.HashSet<>(permessi);
        risultato.removeAll(Set.of(tolti));
        return risultato;
    }

    private static Set<String> unisci(Set<String> a, Set<String> b) {
        Set<String> risultato = new java.util.HashSet<>(a);
        risultato.addAll(b);
        return risultato;
    }
}
