package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

class RuoloAutoritaConverterTest {

    private final RuoloAutoritaConverter converter = new RuoloAutoritaConverter("roles");

    private static Jwt token(List<String> roles) {
        return Jwt.withTokenValue("t").header("alg", "none").subject("u").issuedAt(Instant.now())
                .claim("roles", roles).build();
    }

    @Test
    void mapsKnownRolesToRoleAndPermissionAuthorities() {
        var authorities = converter.convert(token(List.of("viewer", "default-roles-civil-beefy", "offline_access")));

        assertThat(authorities).extracting(GrantedAuthority::getAuthority)
                .containsExactlyInAnyOrder("ROLE_viewer", "attachments:read");
    }

    @Test
    void adminHasEveryPermission() {
        var authorities = converter.convert(token(List.of("admin")));

        assertThat(authorities).extracting(GrantedAuthority::getAuthority)
                .contains("ROLE_admin", "attachments:read", "attachments:write", "assistant:use", "users:manage");
    }

    @Test
    void tokenWithoutRolesHasNoAuthorities() {
        Jwt jwt = Jwt.withTokenValue("t").header("alg", "none").subject("u").build();
        assertThat(converter.convert(jwt)).isEmpty();
    }

    @Test
    void customRoleGrantsOnlyItsPermissionsAndNeverARoleAuthority() {
        // Il token di un utente con un ruolo personalizzato contiene i ruoli-permesso del composito.
        Jwt jwt = token(List.of("acme.contabile", "attachments:read", "notifications:send", "offline_access"));

        assertThat(converter.convert(jwt)).extracting(GrantedAuthority::getAuthority)
                .containsExactlyInAnyOrder("attachments:read", "notifications:send");
        assertThat(converter.permissions(jwt)).extracting(Permesso::code)
                .containsExactlyInAnyOrder("attachments:read", "notifications:send");
    }

    @Test
    void customPermissionsAddToTheBaseRole() {
        var authorities = converter.convert(token(List.of("viewer", "acme.x", "attachments:write")));

        assertThat(authorities).extracting(GrantedAuthority::getAuthority)
                .contains("ROLE_viewer", "attachments:read", "attachments:write")
                .doesNotContain("ROLE_acme.x", "ROLE_attachments:write", "assistant:use");
    }

    @Test
    void unknownCodesLikeAFakePermissionGrantNothing() {
        assertThat(converter.convert(token(List.of("platform:admin", "attachments:delete", "ROLE_admin"))))
                .isEmpty();
    }

    @Test
    void conIlConfrontoLoInvocaConIPermessiDelToken() {
        var confronto = org.mockito.Mockito.mock(ConfrontoPermessi.class);
        var conConfronto = new RuoloAutoritaConverter("roles", confronto);
        conConfronto.convert(token(List.of("viewer")));
        org.mockito.Mockito.verify(confronto).confronta(org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.eq(java.util.Set.of("attachments:read")));
    }

    // --- Le tre sorgenti (ADR 0035, voce 2.9) ---

    private static PermessiDaDatabase lettura(PermessiEffettiviService.PermessiUtente utente) {
        var lettore = org.mockito.Mockito.mock(PermessiDaDatabase.class);
        org.mockito.Mockito.when(lettore.leggi(org.mockito.ArgumentMatchers.any())).thenReturn(utente);
        return lettore;
    }

    @Test
    void conLaSorgenteClaimConcedeSoloDalToken() {
        var lettore = lettura(new PermessiEffettiviService.PermessiUtente(java.util.Set.of("admin"),
                java.util.Set.of("users:manage")));
        var c = new RuoloAutoritaConverter("roles", null, SorgentePermessi.CLAIM, lettore);
        assertThat(c.convert(token(List.of("viewer")))).extracting(GrantedAuthority::getAuthority)
                .containsExactlyInAnyOrder("ROLE_viewer", "attachments:read");
        org.mockito.Mockito.verifyNoInteractions(lettore);
    }

    @Test
    void conLaSorgenteIbridoConcedeDalTokenEIlDatabaseNonConta() {
        var lettore = lettura(new PermessiEffettiviService.PermessiUtente(java.util.Set.of("admin"),
                java.util.Set.of("users:manage")));
        var c = new RuoloAutoritaConverter("roles", null, SorgentePermessi.IBRIDO, lettore);
        assertThat(c.convert(token(List.of("viewer")))).extracting(GrantedAuthority::getAuthority)
                .containsExactlyInAnyOrder("ROLE_viewer", "attachments:read");
        assertThat(c.profilo(token(List.of("viewer"))).ruoli()).containsExactly("viewer");
        org.mockito.Mockito.verifyNoInteractions(lettore);
    }

    @Test
    void conLaSorgenteIbridoLAmministratoreHaTutteLeVociDiMenuELOperatoreQuelleDelCantiere() {
        var c = new RuoloAutoritaConverter("roles");
        assertThat(c.convert(token(List.of("admin")))).extracting(GrantedAuthority::getAuthority)
                .contains("home-numeri:edit", "home-numeri:view", "maestranze-squadra:edit", "roles:manage");
        assertThat(c.profilo(token(List.of("admin"))).permessi()).containsAll(VociMenu.tutti());
        assertThat(c.convert(token(List.of("operator")))).extracting(GrantedAuthority::getAuthority)
                .contains("maestranze-ore:edit", "maestranze-ore:view", "cantieri-elenco:view")
                .doesNotContain("cantieri-elenco:edit", "home-numeri:view");
    }

    @Test
    void conLaSorgenteDbConcedeSoloDalDatabaseEIlClaimNonConta() {
        var lettore = lettura(new PermessiEffettiviService.PermessiUtente(java.util.Set.of("operator", "acme.x"),
                java.util.Set.of("cantieri-elenco:view")));
        var c = new RuoloAutoritaConverter("roles", null, SorgentePermessi.DB, lettore);
        var jwt = token(List.of("admin", "users:manage"));
        assertThat(c.convert(jwt)).extracting(GrantedAuthority::getAuthority)
                .containsExactlyInAnyOrder("ROLE_operator", "cantieri-elenco:view");
        assertThat(c.profilo(jwt).ruoli()).containsExactly("acme.x", "operator");
        assertThat(c.profilo(jwt).permessi()).containsExactly("cantieri-elenco:view");
    }

    @Test
    void conLaSorgenteDbLaLetturaFallitaNonDaAutorita() {
        var lettore = org.mockito.Mockito.mock(PermessiDaDatabase.class);
        org.mockito.Mockito.when(lettore.leggi(org.mockito.ArgumentMatchers.any()))
                .thenThrow(new PermessiNonDisponibiliException(new IllegalStateException("giù")));
        var c = new RuoloAutoritaConverter("roles", null, SorgentePermessi.DB, lettore);
        assertThat(c.convert(token(List.of("admin")))).isEmpty();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> c.profilo(token(List.of("admin"))))
                .isInstanceOf(PermessiNonDisponibiliException.class);
    }

    @Test
    void conLaSorgenteDbSenzaLetturaConfigurataNonDaAutorita() {
        var c = new RuoloAutoritaConverter("roles", null, SorgentePermessi.DB, null);
        assertThat(c.convert(token(List.of("admin")))).isEmpty();
    }
}
