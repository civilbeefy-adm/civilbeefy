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
}
