package it.civilbeefy.api.cantieri;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PersonaleEsternoTest {

    @Test
    void tieneSoloICampiNotiEScartaLeRigheVuote() {
        var esito = PersonaleEsterno.normalizza(List.of(
                Map.of("role", "CSP", "name", " Anna Verdi ", "company", "Studio V", "phone", " ", "extra", "x"),
                Map.of("role", "", "name", " ")), List.of());
        assertThat(esito).hasSize(1);
        assertThat(esito.get(0)).containsOnlyKeys("role", "name", "company")
                .containsEntry("name", "Anna Verdi").containsEntry("company", "Studio V");
    }

    @Test
    void ilRuoloDeveEssereDelMenuOGiaPresente() {
        var rigaVecchia = Map.<String, Object>of("role", "Committente", "name", "Comune");
        assertThatThrownBy(() -> PersonaleEsterno.normalizza(List.of(rigaVecchia), List.of()))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(PersonaleEsterno.normalizza(List.of(rigaVecchia), List.of(rigaVecchia))).hasSize(1);
    }

    @Test
    void ilNomeEObbligatorio() {
        assertThatThrownBy(() -> PersonaleEsterno.normalizza(List.of(Map.<String, Object>of("role", "RUP", "name", "")),
                List.of())).isInstanceOf(ResponseStatusException.class);
    }
}
