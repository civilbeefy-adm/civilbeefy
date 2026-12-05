package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/** Le autorità vengono solo dal database (ADR 0035): il claim dei ruoli del token non concede nulla. */
class RuoloAutoritaConverterTest {

    private static Jwt token(List<String> roles) {
        return Jwt.withTokenValue("t").header("alg", "none").subject("u").issuedAt(Instant.now())
                .claim("roles", roles).build();
    }

    private static PermessiDaDatabase lettura(PermessiEffettiviService.PermessiUtente utente) {
        var lettore = org.mockito.Mockito.mock(PermessiDaDatabase.class);
        org.mockito.Mockito.when(lettore.leggi(org.mockito.ArgumentMatchers.any())).thenReturn(utente);
        return lettore;
    }

    @Test
    void concedeSoloIPermessiDelDatabaseEIlClaimNonConta() {
        var c = new RuoloAutoritaConverter(lettura(new PermessiEffettiviService.PermessiUtente(
                Set.of("operaio", "acme.x"), Set.of("cantieri-elenco:view"))));
        var jwt = token(List.of("admin", "users:manage"));
        assertThat(c.convert(jwt)).extracting(GrantedAuthority::getAuthority)
                .containsExactly("cantieri-elenco:view");
        assertThat(c.profilo(jwt).ruoli()).containsExactly("acme.x", "operaio");
        assertThat(c.profilo(jwt).permessi()).containsExactly("cantieri-elenco:view");
    }

    @Test
    void unUtenteSenzaRuoliNelDatabaseNonHaPermessi() {
        var c = new RuoloAutoritaConverter(lettura(PermessiEffettiviService.PermessiUtente.VUOTO));
        assertThat(c.convert(token(List.of("admin")))).isEmpty();
        assertThat(c.profilo(token(List.of("admin"))).ruoli()).isEmpty();
    }

    @Test
    void laLetturaFallitaNonDaAutorita() {
        var lettore = org.mockito.Mockito.mock(PermessiDaDatabase.class);
        org.mockito.Mockito.when(lettore.leggi(org.mockito.ArgumentMatchers.any()))
                .thenThrow(new PermessiNonDisponibiliException(new IllegalStateException("giù")));
        var c = new RuoloAutoritaConverter(lettore);
        assertThat(c.convert(token(List.of("admin")))).isEmpty();
        assertThatThrownBy(() -> c.profilo(token(List.of("admin"))))
                .isInstanceOf(PermessiNonDisponibiliException.class);
    }

    @Test
    void senzaLetturaConfiguraNonDaAutorita() {
        var c = new RuoloAutoritaConverter(null);
        assertThat(c.convert(token(List.of("admin")))).isEmpty();
    }
}
