package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ValidatoriFiscaliTest {

    @Test
    void partitaIvaConCifraDiControllo() {
        assertThat(ValidatoriFiscali.partitaIvaValida("12345678903")).isTrue();
        assertThat(ValidatoriFiscali.partitaIvaValida("12345678900")).isFalse();
        assertThat(ValidatoriFiscali.partitaIvaValida("1234567890")).isFalse();
        assertThat(ValidatoriFiscali.partitaIvaValida("1234567890A")).isFalse();
    }

    @Test
    void codiceFiscaleDiPersonaFisicaEDiPersonaGiuridica() {
        assertThat(ValidatoriFiscali.codiceFiscaleValido("RSSMRA85T10A562S")).isTrue();
        assertThat(ValidatoriFiscali.codiceFiscaleValido("RSSMRA85T10A562X")).isFalse();
        assertThat(ValidatoriFiscali.codiceFiscaleValido("12345678903")).isTrue();
        assertThat(ValidatoriFiscali.codiceFiscaleValido("12345678900")).isFalse();
        assertThat(ValidatoriFiscali.codiceFiscaleValido("troppo-corto")).isFalse();
    }

    @Test
    void sdiEEmail() {
        assertThat(ValidatoriFiscali.sdiValido("ABC1234")).isTrue();
        assertThat(ValidatoriFiscali.sdiValido("abc1234")).isFalse();
        assertThat(ValidatoriFiscali.sdiValido("ABC12")).isFalse();
        assertThat(ValidatoriFiscali.emailValida("rossi@pec.example")).isTrue();
        assertThat(ValidatoriFiscali.emailValida("rossi@")).isFalse();
    }
}
