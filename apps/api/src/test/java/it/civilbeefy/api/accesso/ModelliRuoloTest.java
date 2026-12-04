package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

/** Coerenza dei modelli dei ruoli standard con il catalogo e con i ruoli esistenti (ADR 0035, voce 2.2). */
class ModelliRuoloTest {

    private final CatalogoPermessi catalogo = new CatalogoPermessi(List.of(new PermessiNucleo()));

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
    void operatorEViewerHannoGliStessiPermessiDiOggi() {
        assertThat(permessi("operator")).isEqualTo(codici(Ruolo.OPERATOR));
        assertThat(permessi("viewer")).isEqualTo(codici(Ruolo.VIEWER));
    }

    @Test
    void iRuoliDellaBetaHannoLaCombinazioneConcordata() {
        assertThat(permessi("operaio")).containsExactlyInAnyOrder("site:work", "site:view");
        assertThat(permessi("caposquadra")).containsExactlyInAnyOrder("site:work", "site:view", "site:team");
        assertThat(permessi("capocantiere")).containsExactlyInAnyOrder("site:coordinate", "site:view",
                "users:manage");
        assertThat(permessi("amministrativo")).containsExactly("management:view");
        // roles:manage per impostazione solo al ruolo di sistema (ADR 0035, sezione 9): il Manager non lo ha.
        assertThat(permessi("manager")).containsExactlyInAnyOrder("management:view", "site:coordinate", "site:view");
        assertThat(permessi("subappaltatore")).isEmpty();
    }

    private static Set<String> permessi(String codice) {
        return ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals(codice)).findFirst().orElseThrow()
                .permessi();
    }

    private static Set<String> codici(Ruolo ruolo) {
        return ruolo.permissions().stream().map(Permesso::code).collect(Collectors.toSet());
    }

    @Test
    void soloIlRuoloDiSistemaHaRolesManagePerImpostazione() {
        assertThat(ModelliRuolo.STANDARD).noneMatch(m -> m.permessi().contains("roles:manage"));
        assertThat(ModelliRuolo.STANDARD.stream().filter(m -> m.codice().equals("manager")).findFirst().orElseThrow()
                .versione()).isEqualTo(2);
    }
}
