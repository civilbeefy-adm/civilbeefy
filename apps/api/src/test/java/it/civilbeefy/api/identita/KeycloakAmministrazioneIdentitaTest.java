package it.civilbeefy.api.identita;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Clock;
import java.util.UUID;

import it.civilbeefy.api.identita.IdentitaProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/** Adattatore Keycloak: solo identità, confini tra aziende e nessuna gestione dei ruoli (ADR 0035). */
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
                "civil-beefy-platform-admin", "segreto"), builder, Clock.systemUTC());
    }

    @Test
    void creatingAUserSendsOnlyIdentityDataAndNeverTouchesRoles() {
        expectToken();
        server.expect(requestTo(ADMIN + "/users")).andExpect(method(HttpMethod.POST))
                .andExpect(org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath("$.attributes.tenant_id[0]")
                        .value(TENANT.toString()))
                // Lo stesso nome e cognome può esistere in più aziende: il nome di accesso è l'email (ADR 0045).
                .andExpect(org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath("$.username")
                        .value("m@example.com"))
                .andRespond(withStatus(HttpStatus.CREATED).location(java.net.URI.create(ADMIN + "/users/" + USER)));
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"id\":\"" + USER + "\",\"username\":\"mario\",\"enabled\":true,"
                        + "\"attributes\":{\"tenant_id\":[\"" + TENANT + "\"]}}", MediaType.APPLICATION_JSON));
        // Nessuna chiamata ai ruoli attesa: il mock rifiuterebbe qualunque altra richiesta.
        UtenteTenant created = identity.createUser(TENANT,
                new NuovoUtenteTenant("M@Example.com", "Mario", "Rossi"), "provvisoria1234");
        assertThat(created.id()).isEqualTo(USER);
        assertThat(created.roles()).isEmpty();
        server.verify();
    }

    @Test
    void deletingACompanyDeletesOnlyItsUsers() {
        expectToken();
        String other = "33333333-3333-3333-3333-333333333333";
        server.expect(requestTo(ADMIN + "/users?briefRepresentation=false&max=1000&q=tenant_id:" + TENANT))
                .andRespond(withSuccess("[{\"id\":\"" + USER + "\",\"attributes\":{\"tenant_id\":[\"" + TENANT + "\"]}},"
                        + "{\"id\":\"" + other + "\",\"attributes\":{\"tenant_id\":[\"" + UUID.randomUUID() + "\"]}}]",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(ADMIN + "/users/" + USER)).andExpect(method(HttpMethod.DELETE))
                .andRespond(withStatus(HttpStatus.NO_CONTENT));
        identity.eliminaAzienda(TENANT);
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
}
