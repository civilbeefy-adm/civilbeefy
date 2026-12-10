package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** Anagrafica azienda (voce 1.2): profilo, referenti, utenti acquistati, fine rapporto. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class AnagraficaAziendaApiTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.failCreate = false;
        org.mockito.Mockito.when(archivioContratti.configurato()).thenReturn(true);
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    /** Crea un'azienda con licenza da {@code maxUsers} e un solo referente; restituisce la risposta. */
    JsonNode create(UUID id, String slug, int maxUsers) throws Exception {
        String body = mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(id, slug, maxUsers)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    UUID newCompany(int maxUsers) throws Exception {
        UUID id = UUID.randomUUID();
        create(id, "az-" + id.toString().substring(0, 8), maxUsers);
        return id;
    }

    long countAsPlatform(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    @Test
    void creatingACompanyPreparesItsRoles() throws Exception {
        UUID id = newCompany(3);
        assertThat(countAsPlatform("select count(*) from tenant_roles where tenant_id = ?", id))
                .isEqualTo(1 + it.civilbeefy.api.accesso.ModelliRuolo.STANDARD.size());
        assertThat(countAsPlatform("select count(*) from tenant_roles where tenant_id = ? and kind = 'system'", id))
                .isEqualTo(1);
    }

    @Test
    void theFirstAdministratorOfANewCompanyOwnsTheSystemRoleInTheDatabase() throws Exception {
        UUID id = UUID.randomUUID();
        JsonNode created = create(id, "az-" + id.toString().substring(0, 8), 3);
        String adminId = created.at("/admin/user/id").asText();
        assertThat(countAsPlatform("select count(*) from user_roles ur join tenant_roles r "
                + "on r.tenant_id = ur.tenant_id and r.id = ur.role_id "
                + "where ur.tenant_id = ? and ur.user_id = ? and r.kind = 'system'", id, adminId)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from user_roles where tenant_id = ?", id)).isEqualTo(1);
        // Registrato come scrittura della console (platform_admin), non dell'azienda.
        assertThat(countAsPlatform("select count(*) from audit_ruoli where tenant_id = ? and action = 'role.assign' "
                + "and source = 'platform_admin' and target_user = ?", id, adminId)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from platform_audit where tenant_id = ? and action = 'role.assign'",
                id)).isEqualTo(1);
    }

    @Test
    void aCompanyDoesNotSeeTheRegistryTables() throws Exception {
        UUID id = newCompany(3);
        assertThat(countAsPlatform("select count(*) from tenant_profiles where tenant_id = ?", id)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ?", id)).isEqualTo(1);
        // Nel contesto di un'altra azienda le tabelle risultano vuote; la propria anagrafica (non i referenti) è visibile.
        UUID other = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (String table : List.of("tenant_profiles", "tenant_contacts", "tenant_deletions")) {
            Long n = ContestoTenant.callAs(other, () -> jdbc.queryForObject("select count(*) from " + table, Long.class));
            assertThat(n).as(table).isZero();
        }
        for (String table : List.of("tenant_contacts", "tenant_deletions")) {
            Long n = ContestoTenant.callAs(id, () -> jdbc.queryForObject("select count(*) from " + table, Long.class));
            assertThat(n).as(table).isZero();
        }
        assertThat(ContestoTenant.callAs(id, () -> jdbc.queryForObject("select count(*) from tenant_profiles",
                Long.class))).isEqualTo(1);
    }

    @Test
    void creationIsAtomicAndCreatesTheAdminAccountOfThePrimaryContact() throws Exception {
        UUID id = UUID.randomUUID();
        JsonNode created = create(id, "atom-" + id.toString().substring(0, 8), 2);
        assertThat(created.at("/admin/temporaryPassword").asText()).hasSize(16);
        var account = identity.users.get(id);
        assertThat(account).singleElement().satisfies(u -> {
            assertThat(u.user().email()).isEqualTo("mario@rossi.example");
            assertThat(u.user().firstName()).isEqualTo("Mario");
        });
        // Il ruolo di sistema è nel database, non nel provider.
        assertThat(ContestoTenant.callAs(id, () -> jdbc.queryForList("SELECT r.code FROM user_roles ur JOIN tenant_roles r "
                + "ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE ur.tenant_id = ?", String.class, id)))
                .containsExactly("admin");
        // L'account conta come utente acquistato: resta un solo posto.
        mvc.perform(get("/api/platform/tenants").param("q", "atom-").with(admin()))
                .andExpect(jsonPath("$.content[0].usedUsers").value(1))
                .andExpect(jsonPath("$.content[0].maxUsers").value(2));
    }

    @Test
    void fiscalDataAndContactsAreValidated() throws Exception {
        String vat = PiattaformaApiTest.partitaIva();
        String slug = "val-" + UUID.randomUUID().toString().substring(0, 8);
        String profile = PiattaformaApiTest.profileJson(vat);
        // P.IVA con cifra di controllo errata
        String wrongVat = vat.substring(0, 10) + (vat.charAt(10) == '9' ? '0' : (char) (vat.charAt(10) + 1));
        expectCreate(profile.replace(vat, wrongVat), PiattaformaApiTest.CONTACTS, 400);
        // Né SDI né PEC
        expectCreate(profile.replace("\"ABC1234\"", "null"), PiattaformaApiTest.CONTACTS, 400);
        // Solo PEC basta; SDI di lunghezza sbagliata no
        expectCreate(profile.replace("\"ABC1234\"", "null").replace("\"pec\":null", "\"pec\":\"rossi@pec.example\""),
                PiattaformaApiTest.CONTACTS, 201);
        expectCreate(PiattaformaApiTest.profileJson(PiattaformaApiTest.partitaIva()).replace("ABC1234", "ABC12"),
                PiattaformaApiTest.CONTACTS, 400);
        // Nessun referente, o nessun principale, o due principali
        expectCreate(PiattaformaApiTest.profileJson(PiattaformaApiTest.partitaIva()), "[]", 400);
        expectCreate(PiattaformaApiTest.profileJson(PiattaformaApiTest.partitaIva()),
                PiattaformaApiTest.CONTACTS.replace("true", "false"), 400);
        String two = PiattaformaApiTest.CONTACTS.replace("]", "") + "," + PiattaformaApiTest.CONTACTS.substring(1);
        expectCreate(PiattaformaApiTest.profileJson(PiattaformaApiTest.partitaIva()), two, 400);
        // Stessa P.IVA di un'altra azienda: conflitto, e l'azienda non resta a metà.
        UUID second = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(second, slug + "-b", 2, profile, PiattaformaApiTest.CONTACTS)))
                .andExpect(status().isConflict());
        assertThat(countAsPlatform("select count(*) from tenants where id = ?", second)).isZero();
    }

    private void expectCreate(String profile, String contacts, int expected) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(id, "x-" + id.toString().substring(0, 8), 2, profile, contacts)))
                .andExpect(status().is(expected));
    }

    @Test
    void ifTheIdentityProviderFailsTheCompanyIsNotCreated() throws Exception {
        identity.failCreate = true;
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(id, "ko-" + id.toString().substring(0, 8), 2)))
                .andExpect(status().is5xxServerError());
        assertThat(countAsPlatform("select count(*) from tenants where id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_profiles where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ?", id)).isZero();
    }

    @Test
    void aContactIdOfAnotherCompanyIsRejectedWithoutTouchingThePrimary() throws Exception {
        UUID a = newCompany(2);
        UUID b = newCompany(2);
        UUID contactOfB = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "select id from tenant_contacts where tenant_id = ?", UUID.class, b));
        String body = "{\"firstName\":\"X\",\"lastName\":\"Y\",\"email\":\"x@y.example\",\"primary\":true}";
        mvc.perform(put("/api/platform/tenants/{id}/contacts/{c}", a, contactOfB).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isConflict());
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ? and is_primary", a)).isEqualTo(1);
    }

    @Test
    void purchasedUsersCannotGoBelowTheExistingOnes() throws Exception {
        UUID id = newCompany(3);
        String user = "{\"username\":\"anna.verdi\",\"email\":\"anna@rossi.example\",\"firstName\":\"Anna\",\"lastName\":\"Verdi\",\"roles\":[\"operaio\"]}";
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(user)).andExpect(status().isCreated());
        String license = "{\"plan\":\"standard\",\"maxUsers\":%d,\"features\":[],\"aiQuotaMonthly\":0}";
        mvc.perform(put("/api/platform/tenants/{id}/license", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(license.formatted(1))).andExpect(status().isConflict());
        mvc.perform(put("/api/platform/tenants/{id}/license", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(license.formatted(2))).andExpect(status().isOk());
    }

    @Test
    void contactsKeepOneAndOnlyOnePrimaryAndNeverTheLastOne() throws Exception {
        UUID id = newCompany(3);
        UUID first = UUID.fromString(json.readTree(mvc.perform(get("/api/platform/tenants/{id}", id).with(admin()))
                .andReturn().getResponse().getContentAsString()).at("/contacts/0/id").asText());
        // L'ultimo referente non si elimina.
        mvc.perform(delete("/api/platform/tenants/{id}/contacts/{c}", id, first).with(admin()))
                .andExpect(status().isConflict());
        // Un secondo referente, non principale; poi principale: il primo smette di esserlo.
        UUID second = UUID.randomUUID();
        String c2 = "{\"firstName\":\"Lucia\",\"lastName\":\"Bianchi\",\"email\":\"lucia@rossi.example\",\"primary\":%s}";
        mvc.perform(put("/api/platform/tenants/{id}/contacts/{c}", id, second).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(c2.formatted(false))).andExpect(status().isOk());
        mvc.perform(put("/api/platform/tenants/{id}/contacts/{c}", id, second).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(c2.formatted(true)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(second.toString()));
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ? and is_primary", id)).isEqualTo(1);
        // Togliere il ruolo di principale all'unico principale: conflitto.
        mvc.perform(put("/api/platform/tenants/{id}/contacts/{c}", id, second).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(c2.formatted(false))).andExpect(status().isConflict());
        // Eliminare il principale richiede di indicarne un altro.
        mvc.perform(delete("/api/platform/tenants/{id}/contacts/{c}", id, second).with(admin()))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/platform/tenants/{id}/contacts/{c}", id, second).param("newPrimary", first.toString())
                .with(admin())).andExpect(status().isNoContent());
        // Ripetuto: nessun errore.
        mvc.perform(delete("/api/platform/tenants/{id}/contacts/{c}", id, second).with(admin()))
                .andExpect(status().isNoContent());
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ? and is_primary", id)).isEqualTo(1);
    }

    @Test
    void archivedCompaniesLeaveTheDefaultListAndAreBlocked() throws Exception {
        UUID id = newCompany(3);
        mvc.perform(put("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("archived"));
        mvc.perform(get("/api/me").with(JwtDiTest.user(id, "viewer"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/platform/tenants").param("size", "100").with(admin()))
                .andExpect(jsonPath("$.content[?(@.id == '%s')]".formatted(id)).isEmpty());
        mvc.perform(get("/api/platform/tenants").param("status", "archived").param("size", "100").with(admin()))
                .andExpect(jsonPath("$.content[?(@.id == '%s')]".formatted(id)).isNotEmpty());
        mvc.perform(get("/api/platform/tenants/{id}/audit", id).with(admin()))
                .andExpect(jsonPath("$[0].action").value("tenant.archive"));
    }

    @Test
    void permanentDeletionNeedsArchivingAndTheNameAndLeavesAMinimalRecord() throws Exception {
        UUID id = newCompany(3);
        String confirm = "{\"confirmName\":\"Rossi S.r.l.\"}";
        // Non archiviata: rifiutata.
        mvc.perform(delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(confirm)).andExpect(status().isConflict());
        mvc.perform(put("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}")).andExpect(status().isOk());
        // Nome sbagliato: rifiutata, nulla è stato toccato.
        mvc.perform(delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmName\":\"Rossi\"}")).andExpect(status().isBadRequest());
        assertThat(identity.users.get(id)).isNotEmpty();

        mvc.perform(delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(confirm)).andExpect(status().isNoContent());
        verify(archivio).eliminaTutti(id);
        verify(archivioContratti).eliminaTutti(id);
        assertThat(identity.users.get(id)).isNull();
        assertThat(countAsPlatform("select count(*) from tenants where id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_profiles where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_contacts where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from licenses where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from platform_audit where tenant_id = ?", id)).isZero();
        // Sopravvive la voce minima: ragione sociale, data e autore.
        ContestoWorker.callAs("platform-admin", () -> {
            var row = jdbc.queryForMap("select * from tenant_deletions where tenant_id = ?", id);
            assertThat(row).containsEntry("name", "Rossi S.r.l.").containsEntry("deleted_by", "adm-1")
                    .containsEntry("deleted_by_name", "Ada Admin").containsKey("deleted_at");
            assertThat(row).hasSize(5);
            return null;
        });
        // Ripetuto: nessun errore; un id mai esistito: 404.
        mvc.perform(delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(confirm)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/platform/tenants/{id}", UUID.randomUUID()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(confirm)).andExpect(status().isNotFound());
    }
}
