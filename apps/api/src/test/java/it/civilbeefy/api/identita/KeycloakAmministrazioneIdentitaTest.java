package it.civilbeefy.api.identita;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Clock;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.identita.IdentitaProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/** Confini tra aziende dell'adattatore Keycloak: il prefisso del nome è l'unico isolamento dei ruoli. */
class KeycloakAmministrazioneIdentitaTest {

    private static final String BASE = "http://keycloak.test";
    private static final String ADMIN = BASE + "/admin/realms/civil-beefy";

    private MockRestServiceServer server;
    private KeycloakAmministrazioneIdentita identity;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        identity = new KeycloakAmministrazioneIdentita(new IdentitaProperties(BASE, "civil-beefy",
                "civil-beefy-platform-admin", "segreto", "civil-beefy-ruoli"), builder, Clock.systemUTC());
    }

    @Test
    void namesOutsideTheCompanyPrefixAreRejectedBeforeAnyCallToTheProvider() {
        // Nessuna richiesta attesa: il mock fallirebbe alla prima chiamata HTTP.
        for (String name : new String[] {"beta.contabile", "acme-2.contabile", "acme.", "acme.A", "acme.x", "acme.con.punto",
                "contabile", "acme.contabile/../x", "acme.con spazio"}) {
            assertThatThrownBy(() -> identity.saveRole("acme", name, Set.of("attachments:read")))
                    .as(name).isInstanceOfSatisfying(AmministrazioneIdentitaException.class,
                            e -> assertThat(e.kind()).isEqualTo(AmministrazioneIdentitaException.Kind.INVALID));
            assertThatThrownBy(() -> identity.deleteRole("acme", name))
                    .as(name).isInstanceOf(AmministrazioneIdentitaException.class);
        }
        assertThatThrownBy(() -> identity.listRoles("Acme/../x")).isInstanceOf(AmministrazioneIdentitaException.class);
        server.verify();
    }

    @Test
    void aRoleOfAnotherCompanyIsNotAssignableToAUser() {
        expectToken();
        // Per l'azienda "acme" il ruolo "beta.contabile" non si assegna: rifiutato senza toccare l'utente.
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"" + USER + "\",\"attributes\":{\"tenant_id\":[\"" + TENANT + "\"]}}",
                        MediaType.APPLICATION_JSON));
        assertThatThrownBy(() -> identity.updateUser(TENANT, "acme", USER, null, List.of("operator", "beta.contabile")))
                .isInstanceOfSatisfying(AmministrazioneIdentitaException.class,
                        e -> assertThat(e.kind()).isEqualTo(AmministrazioneIdentitaException.Kind.INVALID));
        server.verify();
    }

    @Test
    void aRoleStillAssignedIsNotDeletedEvenThoughTheProviderWouldAllowIt() {
        expectToken();
        expectRolesClient();
        server.expect(requestTo(ADMIN + "/clients/ruoli-uuid/roles/acme.contabile")).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"r1\",\"name\":\"acme.contabile\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(ADMIN + "/clients/ruoli-uuid/roles/acme.contabile/users?max=1"))
                .andRespond(withSuccess("[{\"id\":\"" + USER + "\"}]", MediaType.APPLICATION_JSON));
        // Nessuna DELETE attesa: se partisse, il mock la rifiuterebbe.
        assertThatThrownBy(() -> identity.deleteRole("acme", "acme.contabile"))
                .isInstanceOfSatisfying(AmministrazioneIdentitaException.class,
                        e -> assertThat(e.kind()).isEqualTo(AmministrazioneIdentitaException.Kind.CONFLICT));
        server.verify();
    }

    @Test
    void deletingAnUnassignedOrMissingRoleIsIdempotent() {
        expectToken();
        expectRolesClient();
        server.expect(requestTo(ADMIN + "/clients/ruoli-uuid/roles/acme.contabile")).andExpect(method(HttpMethod.GET))
                .andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON).body("{}"));
        assertThat(identity.deleteRole("acme", "acme.contabile")).isFalse();
        server.verify();
    }

    @Test
    void inviteIsSentOnlyForAUserOfTheCompanyAndUsesTheUpdatePasswordAction() {
        expectToken();
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"" + USER + "\",\"attributes\":{\"tenant_id\":[\"" + TENANT + "\"]}}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(ADMIN + "/users/" + USER + "/execute-actions-email?lifespan=259200"))
                .andExpect(method(HttpMethod.PUT))
                .andExpect(org.springframework.test.web.client.match.MockRestRequestMatchers.content().json("[\"UPDATE_PASSWORD\"]"))
                .andRespond(withStatus(HttpStatus.NO_CONTENT));
        identity.inviaInvito(TENANT, USER);
        server.verify();
    }

    @Test
    void inviteOfAUserOfAnotherCompanyIsNotFoundAndNothingIsSent() {
        expectToken();
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"" + USER + "\",\"attributes\":{\"tenant_id\":[\"" + UUID.randomUUID() + "\"]}}",
                        MediaType.APPLICATION_JSON));
        assertThatThrownBy(() -> identity.inviaInvito(TENANT, USER))
                .isInstanceOfSatisfying(AmministrazioneIdentitaException.class,
                        e -> assertThat(e.kind()).isEqualTo(AmministrazioneIdentitaException.Kind.NOT_FOUND));
        server.verify();
    }

    @Test
    void inviteFailureBecauseOfTheMailServerIsReportedAsUnavailable() {
        expectToken();
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"" + USER + "\",\"attributes\":{\"tenant_id\":[\"" + TENANT + "\"]}}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(ADMIN + "/users/" + USER + "/execute-actions-email?lifespan=259200"))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR).contentType(MediaType.APPLICATION_JSON).body("{}"));
        assertThatThrownBy(() -> identity.inviaInvito(TENANT, USER))
                .isInstanceOfSatisfying(AmministrazioneIdentitaException.class, e -> {
                    assertThat(e.kind()).isEqualTo(AmministrazioneIdentitaException.Kind.UNAVAILABLE);
                    assertThat(e.getMessage()).contains("Invito non inviato");
                });
    }

    private static final UUID TENANT = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final String USER = "22222222-2222-2222-2222-222222222222";

    private void expectToken() {
        server.expect(requestTo(BASE + "/realms/civil-beefy/protocol/openid-connect/token"))
                .andRespond(withSuccess("{\"access_token\":\"t\",\"expires_in\":300}", MediaType.APPLICATION_JSON));
    }

    private void expectRolesClient() {
        server.expect(requestTo(ADMIN + "/clients?clientId=civil-beefy-ruoli"))
                .andRespond(withSuccess("[{\"id\":\"ruoli-uuid\",\"clientId\":\"civil-beefy-ruoli\"}]",
                        MediaType.APPLICATION_JSON));
    }
}
