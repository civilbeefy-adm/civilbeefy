package it.civilbeefy.api.utenti;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.Set;

import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.ia.IaNonDisponibileException;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RichiestaSuggerimento;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.SuggerimentoMappatura;
import org.junit.jupiter.api.Test;

class SuggerimentoImportazioneServiceTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Set<String> VALORI = Set.of("Capo squadra", "Geometra");
    private static final Set<String> CODICI = Set.of("operator", "capo");

    private static SuggerimentoMappatura leggi(String json, int colonne) {
        return SuggerimentoImportazioneService.interpreta(json, colonne, VALORI, CODICI, MAPPER);
    }

    @Test
    void keepsAValidSuggestionAndOnlyTheRoleMappingsThatExist() {
        SuggerimentoMappatura s = leggi("""
                ```json
                {"email": 2, "nome": 1, "cognome": 0, "nomeCompleto": null, "cognomePrima": true,
                 "username": null, "ruolo": 3,
                 "ruoli": {"Capo squadra": "capo", "Geometra": "inesistente", "Altro": "operator"}}
                ```""", 4);
        assertThat(s).isEqualTo(new SuggerimentoMappatura(2, 1, 0, null, true, null, 3, Map.of("Capo squadra", "capo")));
    }

    @Test
    void dropsIndexesOutsideTheFileAndColumnsUsedTwice() {
        SuggerimentoMappatura s = leggi("""
                {"email": 7, "nome": 1, "cognome": 1, "username": -1, "ruolo": 0}""", 3);
        assertThat(s.email()).isNull();
        assertThat(s.firstName()).isEqualTo(1);
        assertThat(s.lastName()).isNull();
        assertThat(s.username()).isNull();
        assertThat(s.role()).isEqualTo(0);
    }

    @Test
    void aSingleFullNameColumnExcludesSeparateNameAndSurname() {
        SuggerimentoMappatura s = leggi("""
                {"email": 1, "nomeCompleto": 0, "nome": 2, "cognome": 3, "cognomePrima": false}""", 4);
        assertThat(s.fullName()).isEqualTo(0);
        assertThat(s.firstName()).isNull();
        assertThat(s.lastName()).isNull();
        assertThat(s.surnameFirst()).isFalse();
    }

    @Test
    void roleMappingsAreIgnoredWithoutARoleColumn() {
        assertThat(leggi("""
                {"email": 0, "ruolo": null, "ruoli": {"Geometra": "capo"}}""", 2).roles()).isEmpty();
    }

    @Test
    void anUnreadableAnswerIsReportedAsUnavailableSoTheUserMapsByHand() {
        assertThatThrownBy(() -> leggi("non è json", 3)).isInstanceOf(IaNonDisponibileException.class);
        assertThatThrownBy(() -> leggi("[1,2]", 3)).isInstanceOf(IaNonDisponibileException.class);
    }

    @Test
    void examplesAreReducedToTheirShapeSoNoRealDataLeavesTheServer() {
        assertThat(SuggerimentoImportazioneService.forma("Mario Rossi")).isEqualTo("Xxxxx Xxxxx");
        assertThat(SuggerimentoImportazioneService.forma("ROSSI Mario")).isEqualTo("XXXXX Xxxxx");
        assertThat(SuggerimentoImportazioneService.forma("mario.rossi@ditta.it")).isEqualTo("xxxxx.xxxxx@xxxxx.xx");
        assertThat(SuggerimentoImportazioneService.forma("RSSMRA80A01H501U")).isEqualTo("XXXXXX99X99X999X");
        assertThat(SuggerimentoImportazioneService.forma("D'Angelo Àlvaro")).isEqualTo("X'Xxxxxx Xxxxxx");
        assertThat(SuggerimentoImportazioneService.forma("a-b-".repeat(25))).hasSize(40);
        assertThat(SuggerimentoImportazioneService.forma(null)).isEmpty();
        // Idempotente: il client ha già ridotto le celle.
        assertThat(SuggerimentoImportazioneService.forma("Xxxxx Xxxxx")).isEqualTo("Xxxxx Xxxxx");
    }

    @Test
    void theMessageForTheModelCarriesOnlyHeadersShapesRoleValuesAndRoles() {
        var servizio = new SuggerimentoImportazioneService(null, null, null, null, MAPPER);
        String messaggio = servizio.descrivi(new RichiestaSuggerimento(List.of("Cognome", "Email"),
                List.of(List.of("Rossi", "m.rossi@ditta.it")), List.of("Geometra")),
                List.of(Map.of("codice", "capo", "nome", "Capocantiere")));
        assertThat(messaggio).contains("\"titolo\":\"Cognome\"", "Xxxxx", "x.xxxxx@xxxxx.xx", "Geometra", "Capocantiere")
                .doesNotContain("Rossi", "m.rossi", "ditta");
    }
}
