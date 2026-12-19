package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

/** Coerenza dei modelli dei ruoli standard con il catalogo e con i ruoli esistenti (ADR 0035, voce 2.2). */
class ModelliRuoloTest {

    private final CatalogoPermessi catalogo = new CatalogoPermessi(List.of(new PermessiNucleo(), new PermessiMenu(),
            new it.civilbeefy.api.contabilita.PermessiContabilita(),
            new it.civilbeefy.api.attrezzature.PermessiAttrezzature(),
            new it.civilbeefy.api.fornitori.PermessiFornitori()));

    @Test
    void ogniPermessoDeiModelliEsisteNelCatalogo() {
        for (ModelloRuolo m : ModelliRuolo.STANDARD) {
            assertThat(m.permessi()).as("permessi del modello %s", m.codice()).allMatch(catalogo::contiene);
        }
    }

    @Test
    void iCodiciSonoUniciENonCollidonoConIlRuoloDiSistema() {
        Set<String> codici = ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice).collect(Collectors.toSet());
        assertThat(codici).hasSize(ModelliRuolo.STANDARD.size()).doesNotContain(ModelliRuolo.CODICE_SISTEMA);
    }

    @Test
    void iRuoliDellAziendaSonoQuelliConcordati() {
        Set<String> visibili = ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice).collect(Collectors.toSet());
        assertThat(visibili).containsExactlyInAnyOrder("proprieta", "manager", "amministrativo",
                "capocantiere", "caposquadra", "operaio", "subappaltatore");
        assertThat(ModelliRuolo.trova("subappaltatore").orElseThrow().etichetta())
                .isEqualTo("Subappaltatore / Cottimista");
    }

    @Test
    void ogniVoceDiMenuHaVedereEModificareEModificareImplicaVedere() {
        for (VociMenu.Voce v : VociMenu.TUTTE) {
            assertThat(catalogo.trova(v.vedere())).as(v.vedere()).isPresent();
            assertThat(catalogo.trova(v.modificare()).orElseThrow().implica()).as(v.modificare())
                    .containsExactly(v.vedere());
        }
        assertThat(VociMenu.TUTTE).extracting(VociMenu.Voce::chiave).doesNotHaveDuplicates();
    }

    @Test
    void iRuoliOperativiHannoLeVociDiMenuConcordate() {
        // Operaio: modifica ciò che fa in cantiere, consulta i dati di cantiere.
        assertThat(permessi("operaio")).contains("maestranze-ore:edit", "materiali-usato:edit", "cantieri-elenco:view")
                .doesNotContain("maestranze-squadra:edit", "cantieri-elenco:edit", "home-numeri:view");
        // Caposquadra: in più «La mia squadra».
        assertThat(permessi("caposquadra")).contains("maestranze-ore:edit", "maestranze-squadra:edit",
                "cantieri-elenco:view").doesNotContain("maestranze-personale:view");
        // Capocantiere: il cantiere lo crea chi sta sopra e lo nomina; lui modifica dati e nomine, non crea né cancella.
        assertThat(permessi("capocantiere")).contains("maestranze-personale:edit", "cantieri-elenco:view",
                "cantieri-dati:edit", "cantieri-nomine:edit", "users:manage")
                .doesNotContain("cantieri-elenco:edit", "home-numeri:view", "contabilita-costi:view");
        assertThat(permessi("amministrativo")).containsAll(VociMenu.modifica(VociMenu.Area.DIREZIONE))
                .contains("materiali-ddt:view", "materiali-elenco:view", "attachments:read")
                .doesNotContain("materiali-ddt:edit", "materiali-elenco:edit");
        // Tranne «chiedere un'offerta», che fa solo il capocantiere (voce 1.18b, decisione 2).
        Set<String> vociManager = new java.util.HashSet<>(VociMenu.modifica(VociMenu.Area.DIREZIONE,
                VociMenu.Area.COORDINAMENTO, VociMenu.Area.CANTIERE));
        vociManager.remove("fornitori-offerte:edit");
        assertThat(permessi("manager")).containsAll(vociManager);
        assertThat(permessi("subappaltatore")).isEmpty();
    }

    @Test
    void ilCostoDelleOreLoVedeChiVedeLElencoPersonale() {
        // Voce 1.12h, decisioni di Alex del 12/12/2026 (punti 4 e 5): costo della settimana per Manager,
        // Amministrativo, Proprietà e Capocantiere; l'Amministrativo gestisce anche l'elenco personale.
        for (String r : new String[] { "proprieta", "manager", "amministrativo", "capocantiere" }) {
            assertThat(permessi(r)).as(r).contains("maestranze-elenco:view");
        }
        assertThat(permessi("amministrativo")).contains("maestranze-elenco:edit", "cantieri-elenco:view")
                .doesNotContain("maestranze-personale:view", "maestranze-subappalto:view");
        for (String r : new String[] { "caposquadra", "operaio", "subappaltatore" }) {
            assertThat(permessi(r)).as(r).doesNotContain("maestranze-elenco:view");
        }
    }

    @Test
    void ilCaposquadraRaggiungeOggiERapportinoDallaBarraInBasso() {
        // Voce 4.7c: la barra in basso sul telefono mostra Oggi e Rapportino, in sola lettura per il caposquadra.
        assertThat(permessi("caposquadra")).contains("home-oggi:view", "rapportini-giorno:view")
                .doesNotContain("home-oggi:edit", "rapportini-giorno:edit", "home-numeri:view");
        assertThat(ModelliRuolo.trova("caposquadra").orElseThrow().versione()).isEqualTo(9);
    }

    @Test
    void indagineDiMercatoComeDecisoDaAlex() {
        // Voce 1.18a, docs/moduli/fornitori.md: Capocantiere, Manager, Amministrativo e Proprietà.
        for (String r : new String[] { "proprieta", "manager", "amministrativo", "capocantiere" }) {
            assertThat(permessi(r)).as(r).contains("fornitori-indagine:view", "fornitori-indagine:edit");
        }
        for (String r : new String[] { "caposquadra", "operaio", "subappaltatore" }) {
            assertThat(permessi(r)).as(r).doesNotContain("fornitori-indagine:view");
        }
    }

    @Test
    void richiesteDiOffertaComeDecisoDaAlex() {
        // Voce 1.18b, decisioni 1 e 2: chiede solo il capocantiere, lavora l'ufficio (Manager, Amministrativo,
        // Proprietà); caposquadra e operaio non vedono la voce.
        assertThat(permessi("capocantiere")).contains("fornitori-offerte:view", "fornitori-offerte:edit")
                .doesNotContain("quote-requests:manage");
        for (String r : new String[] { "proprieta", "manager", "amministrativo" }) {
            assertThat(permessi(r)).as(r).contains("fornitori-offerte:view", "quote-requests:manage")
                    .doesNotContain("fornitori-offerte:edit");
        }
        for (String r : new String[] { "caposquadra", "operaio", "subappaltatore" }) {
            assertThat(permessi(r)).as(r).doesNotContain("fornitori-offerte:view", "fornitori-offerte:edit",
                    "quote-requests:manage");
        }
    }

    @Test
    void attrezzatureComeDecisoDaAlex() {
        // Il parco lo modificano solo Manager e Proprietà; il capocantiere lo consulta e carica sui cantieri.
        assertThat(permessi("capocantiere")).contains("attrezzature-parco:view", "attrezzature-inventario:edit",
                "attrezzature-noleggi:edit", "attrezzature-segnalazioni:edit").doesNotContain("attrezzature-parco:edit");
        assertThat(permessi("manager")).contains("attrezzature-parco:edit", "attrezzature-segnalazioni:edit");
        assertThat(permessi("amministrativo")).contains("attrezzature-parco:view", "attrezzature-noleggi:view")
                .doesNotContain("attrezzature-parco:edit", "attrezzature-noleggi:edit");
        // Operaio e caposquadra segnalano i problemi, senza vedere parco e noleggi (quindi nemmeno i costi).
        for (String r : new String[] { "operaio", "caposquadra" }) {
            assertThat(permessi(r)).contains("attrezzature-segnalazioni:view")
                    .doesNotContain("attrezzature-segnalazioni:edit", "attrezzature-parco:view",
                            "attrezzature-noleggi:view");
        }
    }

    @Test
    void laProprietaHaTutteLeVociInModificaMaNonGestisceIRuoli() {
        // Tranne «chiedere un'offerta», che fa solo il capocantiere (voce 1.18b, decisione 2).
        Set<String> voci = new java.util.HashSet<>(VociMenu.tutti());
        voci.remove("fornitori-offerte:edit");
        assertThat(permessi("proprieta")).containsAll(voci).contains("users:manage", "company:manage")
                .doesNotContain("roles:manage");
    }

    private static Set<String> permessi(String codice) {
        return ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals(codice)).findFirst().orElseThrow()
                .permessi();
    }

    @Test
    void iRuoliDiCantiereVedonoSoloICantieriAssegnati() {
        // Richiesta di Jorge del 17/12/2026 (voce 1.9): capocantiere, caposquadra e operaio vedono solo i loro cantieri.
        assertThat(ModelliRuolo.STANDARD).allSatisfy(m -> assertThat(m.ambito()).as(m.codice()).isEqualTo(
                java.util.Set.of("capocantiere", "caposquadra", "operaio").contains(m.codice()) ? "assigned" : "all"));
    }

    @Test
    void soloIlRuoloDiSistemaHaRolesManagePerImpostazione() {
        assertThat(ModelliRuolo.STANDARD).noneMatch(m -> m.permessi().contains("roles:manage"));
        assertThat(ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals("manager")).findFirst().orElseThrow()
                .versione()).isEqualTo(9);
    }

    @Test
    void gasolioComeDecisoDaAlex() {
        // Voce 1.16d: tutti i ruoli di cantiere registrano carichi e rifornimenti; il prezzo solo Amministrativo e
        // Manager (e la Proprietà, che ha tutto).
        for (String r : new String[] { "manager", "capocantiere", "caposquadra", "operaio" }) {
            assertThat(permessi(r)).as(r).contains("attrezzature-gasolio:edit");
        }
        for (String r : new String[] { "proprieta", "manager", "amministrativo" }) {
            assertThat(permessi(r)).as(r).contains("fuel:price");
        }
        for (String r : new String[] { "capocantiere", "caposquadra", "operaio" }) {
            assertThat(permessi(r)).as(r).doesNotContain("fuel:price");
        }
        // Risposta 4 di Alex del 15/12/2026: un carico con il prezzo lo corregge anche il capocantiere.
        assertThat(permessi("capocantiere")).contains("fuel:correct");
        for (String r : new String[] { "caposquadra", "operaio" }) {
            assertThat(permessi(r)).as(r).doesNotContain("fuel:correct");
        }
    }

    @Test
    void oreDeiMezziConfermateDalCapocantiere() {
        // Voce 1.16g, decisione 20 di Alex del 16/12/2026: le ore del caposquadra sono una proposta da confermare.
        for (String r : new String[] { "proprieta", "manager", "capocantiere" }) {
            assertThat(permessi(r)).as(r).contains("equipment-hours:approve");
        }
        for (String r : new String[] { "amministrativo", "caposquadra", "operaio" }) {
            assertThat(permessi(r)).as(r).doesNotContain("equipment-hours:approve");
        }
    }

    @Test
    void contabilitaComeDecisoDaAlex() {
        // Domanda C2 della voce 1.17: direzione e amministrazione confermano e sbloccano; il capocantiere prepara i SAL
        // dei subappaltatori senza lucchetto né pagamenti, e non vede i costi industriali.
        for (String r : new String[] { "proprieta", "manager", "amministrativo" }) {
            assertThat(permessi(r)).as(r).contains("accounting:approve", "contabilita-costi:edit",
                    "contabilita-passiva:edit");
        }
        assertThat(permessi("amministrativo")).contains("attachments:write");
        assertThat(permessi("capocantiere")).contains("contabilita-passiva:view", "contabilita-passiva:edit",
                        "contabilita-attiva:view", "contabilita-attiva:edit")
                .doesNotContain("accounting:approve", "contabilita-costi:view", "contabilita-situazione:view");
        // Voce 1.17d: la situazione cantiere è della direzione e dell'amministrazione.
        for (String r : new String[] { "proprieta", "manager", "amministrativo" }) {
            assertThat(permessi(r)).as(r).contains("contabilita-attiva:edit", "contabilita-situazione:edit");
        }
        for (String r : new String[] { "caposquadra", "operaio", "subappaltatore" }) {
            assertThat(permessi(r)).as(r).doesNotContain("accounting:approve", "contabilita-passiva:view",
                    "contabilita-costi:view", "contabilita-attiva:view", "contabilita-situazione:view");
        }
    }
}
