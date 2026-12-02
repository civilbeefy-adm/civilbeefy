package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.stream.StreamSupport;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/**
 * Il realm versionato deve restare allineato al codice (ADR 0025): un ruolo del realm per ogni
 * {@link Permesso}, con lo stesso codice, più i ruoli base di {@link Ruolo} e il client che contiene
 * i ruoli personalizzati. Un permesso nuovo senza ruolo nel realm non sarebbe assegnabile ai ruoli
 * personalizzati.
 */
class RealmPermessiTest {

    private static final Path REALM = Path.of("../../infra/keycloak/realm/civil-beefy-realm.json");

    private static JsonNode realm() throws Exception {
        return new ObjectMapper().readTree(Files.readString(REALM));
    }

    private static List<String> realmRoles(JsonNode realm) {
        return StreamSupport.stream(realm.path("roles").path("realm").spliterator(), false)
                .map(r -> r.path("name").asText()).toList();
    }

    @Test
    void everyPermissionIsARealmRoleWithTheSameCodeAndViceVersa() throws Exception {
        List<String> names = realmRoles(realm());
        List<String> permissionRoles = names.stream().filter(n -> n.contains(":")).toList();

        assertThat(permissionRoles).containsExactlyInAnyOrderElementsOf(
                Arrays.stream(Permesso.values()).map(Permesso::code).toList());
    }

    @Test
    void theBaseRolesAreStillInTheRealm() throws Exception {
        assertThat(realmRoles(realm())).containsAll(Arrays.stream(Ruolo.values()).map(Ruolo::code).toList());
    }

    @Test
    void theCustomRolesClientExistsWithoutAnyLoginFlow() throws Exception {
        JsonNode client = StreamSupport.stream(realm().path("clients").spliterator(), false)
                .filter(c -> "civil-beefy-ruoli".equals(c.path("clientId").asText())).findFirst().orElseThrow();

        assertThat(client.path("bearerOnly").asBoolean()).isTrue();
        assertThat(client.path("standardFlowEnabled").asBoolean(true)).isFalse();
        assertThat(client.path("directAccessGrantsEnabled").asBoolean(true)).isFalse();
        assertThat(client.path("serviceAccountsEnabled").asBoolean(true)).isFalse();
    }

    /** Passkey facoltativa (voce 5.14): attiva per i dipendenti, senza cambiare il flusso di accesso; gli amministratori restano su password + OTP. */
    @Test
    void passkeyIsEnabledForEmployeesButNeverRequiredAndNotForPlatformAdmins() throws Exception {
        JsonNode employees = realm();
        JsonNode admins = new ObjectMapper()
                .readTree(Files.readString(Path.of("../../infra/keycloak/realm/piattaforma-realm.json")));

        assertThat(employees.path("webAuthnPolicyPasswordlessPasskeysEnabled").asBoolean()).isTrue();
        assertThat(employees.path("webAuthnPolicyPasswordlessUserVerificationRequirement").asText()).isEqualTo("required");
        assertThat(employees.path("webAuthnPolicyPasswordlessRpId").asText("")).isEmpty();
        assertThat(employees.path("webAuthnPolicyPasswordlessResidentKey").asText()).isEqualTo("required");
        assertThat(employees.has("browserFlow")).isFalse();
        // L'installazione esistente riceve gli stessi valori dallo script di setup.
        String script = Files.readString(Path.of("../../infra/keycloak/setup/keycloak-setup.sh"));
        assertThat(script).contains("\"webAuthnPolicyPasswordlessPasskeysEnabled\": true",
                "\"webAuthnPolicyPasswordlessUserVerificationRequirement\": \"required\"",
                "\"webAuthnPolicyPasswordlessResidentKey\": \"required\"");
        assertThat(admins.path("webAuthnPolicyPasswordlessPasskeysEnabled").asBoolean()).isFalse();
        assertThat(admins.path("browserFlow").asText()).isEqualTo("browser-otp-obbligatoria");
    }
}
