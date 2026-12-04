package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

/** Coerenza dei modelli dei ruoli standard con il catalogo e con i ruoli esistenti (ADR 0035, voce 2.2). */
class ModelliRuoloTest {

    private final CatalogoPermessi catalogo = new CatalogoPermessi(List.of(new PermessiNucleo(), new PermessiMenu()));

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
        Set<String> visibili = ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice)
                .filter(c -> !ModelliRuolo.BASE_TECNICI.contains(c)).collect(Collectors.toSet());
        assertThat(visibili).containsExactlyInAnyOrder("proprieta", "manager", "responsabile", "amministrativo",
                "capocantiere", "caposquadra", "operaio", "subappaltatore");
        assertThat(ModelliRuolo.trova("subappaltatore").orElseThrow().etichetta())
                .isEqualTo("Subappaltatore / Cottimista");
    }

    @Test
    void operatorEViewerSonoRuoliBaseTecniciConGliStessiPermessiDeiRuoliBase() {
        assertThat(ModelliRuolo.BASE_TECNICI).containsExactlyInAnyOrder("operator", "viewer");
        Set<String> operatore = codici(Ruolo.OPERATOR);
        operatore.addAll(Ruolo.OPERATOR.vociDiMenu());
        assertThat(permessi("operator")).isEqualTo(operatore);
        assertThat(permessi("viewer")).isEqualTo(codici(Ruolo.VIEWER));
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
        assertThat(permessi("capocantiere")).contains("maestranze-personale:edit", "cantieri-elenco:edit",
                "users:manage").doesNotContain("home-numeri:view", "contabilita-costi:view");
        assertThat(permessi("amministrativo")).containsExactlyInAnyOrderElementsOf(
                VociMenu.modifica(VociMenu.Area.DIREZIONE));
        assertThat(permessi("manager")).containsAll(VociMenu.modifica(VociMenu.Area.DIREZIONE,
                VociMenu.Area.COORDINAMENTO, VociMenu.Area.CANTIERE));
        assertThat(permessi("subappaltatore")).isEmpty();
    }

    @Test
    void laProprietaHaTutteLeVociInModificaMaNonGestisceIRuoli() {
        assertThat(permessi("proprieta")).containsAll(VociMenu.tutti()).contains("users:manage")
                .doesNotContain("roles:manage");
    }

    private static Set<String> codici(Ruolo ruolo) {
        return ruolo.permissions().stream().map(Permesso::code).collect(Collectors.toCollection(java.util.HashSet::new));
    }

    private static Set<String> permessi(String codice) {
        return ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals(codice)).findFirst().orElseThrow()
                .permessi();
    }

    @Test
    void soloIlRuoloDiSistemaHaRolesManagePerImpostazione() {
        assertThat(ModelliRuolo.STANDARD).noneMatch(m -> m.permessi().contains("roles:manage"));
        assertThat(ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals("manager")).findFirst().orElseThrow()
                .versione()).isEqualTo(3);
    }
}
