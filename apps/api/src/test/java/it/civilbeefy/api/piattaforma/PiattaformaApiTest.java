package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.RuoloAziendale;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;

/** Console di piattaforma: chi può entrare, cosa vede, cosa registra. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class PiattaformaApiTest extends TestIntegrazioneBase {

    static final String ISSUER = "http://localhost:0/realms/piattaforma";

    @Autowired
    MockMvc mvc;
    @Autowired
    PiattaformaProperties properties;
    @Autowired
    IdentitaFinta identity;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    JdbcTemplate jdbc;

    UUID existingTenant;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.roles.clear();
        identity.sessionsClosedFor.clear();
        existingTenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
    }

    JwtRequestPostProcessor admin() {
        return platformToken(ISSUER, "platform-admin");
    }

    JwtRequestPostProcessor platformToken(String issuer, String... roles) {
        return jwt().jwt(j -> j.issuer(issuer).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of(roles)))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    static String partitaIva() {
        java.util.Random r = new java.util.Random();
        int[] d = new int[11];
        int sum = 0;
        for (int i = 0; i < 10; i++) {
            d[i] = r.nextInt(10);
            int v = i % 2 == 1 ? d[i] * 2 : d[i];
            sum += v > 9 ? v - 9 : v;
        }
        d[10] = (10 - sum % 10) % 10;
        StringBuilder b = new StringBuilder();
        for (int x : d) {
            b.append(x);
        }
        return b.toString();
    }

    static String profileJson(String vat) {
        return """
                {"vatNumber":"%s","taxCode":null,"email":"info@rossi.example","sdiCode":"ABC1234","pec":null,
                 "street":"Via Roma 1","postalCode":"00100","city":"Roma","province":"RM","country":"IT","notes":null}
                """.formatted(vat);
    }

    static final String CONTACTS = """
            [{"firstName":"Mario","lastName":"Rossi","email":"mario@rossi.example","phone":"+39 06 1234567",
              "jobRole":"Titolare","primary":true}]
            """;

    static String newTenantJson(UUID id, String slug, int maxUsers) {
        return newTenantJson(id, slug, maxUsers, profileJson(partitaIva()), CONTACTS);
    }

    static String newTenantJson(UUID id, String slug, int maxUsers, String profile, String contacts) {
        return """
                {"id":"%s","name":"Rossi S.r.l.","slug":"%s",
                 "license":{"plan":"standard","maxUsers":%d,"features":["aiAssistant"],"aiQuotaMonthly":100,
                            "validUntil":"2099-12-31T00:00:00Z"},
                 "profile":%s,"contacts":%s}
                """.formatted(id, slug, maxUsers, profile, contacts);
    }

    @Test
    void withoutTokenTheConsoleIsClosed() throws Exception {
        mvc.perform(get("/api/platform/tenants")).andExpect(status().isUnauthorized());
    }

    @Test
    void employeesOfACompanyCannotUseTheConsole() throws Exception {
        // Token del realm delle aziende, anche di un amministratore dell'azienda.
        mvc.perform(get("/api/platform/tenants").with(JwtDiTest.user(existingTenant, "admin")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/platform/tenants").with(JwtDiTest.user(existingTenant, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content(newTenantJson(UUID.randomUUID(), "intruso", 5)))
                .andExpect(status().isForbidden());
    }

    @Test
    void platformRoleFromAnotherIssuerOrWithoutRoleIsRejected() throws Exception {
        mvc.perform(get("/api/platform/tenants").with(platformToken("http://localhost:0/realms/civil-beefy", "platform-admin")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/platform/tenants").with(platformToken(ISSUER, "admin")))
                .andExpect(status().isForbidden());
    }

    @Test
    void platformTokenDoesNotOpenCompanyData() throws Exception {
        // Nessun tenant nel token degli amministratori: le API delle aziende restano chiuse.
        mvc.perform(get("/api/attachments").with(admin())).andExpect(status().isForbidden());
    }

    @Test
    void createListAndUpdateACompanyWithItsLicense() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(newTenantJson(id, "rossi-" + id.toString().substring(0, 8), 5)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tenant.status").value("active"))
                .andExpect(jsonPath("$.tenant.license.maxUsers").value(5))
                .andExpect(jsonPath("$.tenant.license.features[0]").value("aiAssistant"))
                .andExpect(jsonPath("$.tenant.contacts[0].primary").value(true))
                .andExpect(jsonPath("$.admin.user.username").value("rossi-" + id.toString().substring(0, 8) + ".admin"))
                .andExpect(jsonPath("$.admin.user.roles[0]").value("admin"))
                .andExpect(jsonPath("$.admin.temporaryPassword").isString());

        // Il database è condiviso tra i test: la pagina deve contenere anche le aziende create dagli altri.
        mvc.perform(get("/api/platform/tenants?size=100").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[?(@.id == '%s')].name".formatted(id)).value("Rossi S.r.l."))
                .andExpect(jsonPath("$.content[?(@.id == '%s')].usedUsers".formatted(id)).value(1))
                .andExpect(jsonPath("$.content[?(@.id == '%s')].slug".formatted(existingTenant)).exists());

        mvc.perform(put("/api/platform/tenants/{id}/license", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"plan\":\"pro\",\"maxUsers\":20,\"features\":[],\"aiQuotaMonthly\":0,\"validUntil\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.license.plan").value("pro"))
                .andExpect(jsonPath("$.license.validUntil").doesNotExist());

        // La licenza aggiornata vale per l'azienda.
        mvc.perform(get("/api/entitlements").with(JwtDiTest.user(id, "viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan").value("pro"));

        mvc.perform(get("/api/platform/tenants/{id}/audit", id).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].action").value("license.update"))
                .andExpect(jsonPath("$[0].actorName").value("Ada Admin"))
                .andExpect(jsonPath("$[1].action").value("user.create"))
                // Il primo amministratore riceve il ruolo di sistema nel database (voce 2.7).
                .andExpect(jsonPath("$[2].action").value("role.assign"))
                .andExpect(jsonPath("$[3].action").value("tenant.create"));
    }

    @Test
    void duplicateSlugAndUnknownFeaturesAreRejected() throws Exception {
        UUID id = UUID.randomUUID();
        String slug = "dup-" + id.toString().substring(0, 8);
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(newTenantJson(id, slug, 5))).andExpect(status().isCreated());
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(newTenantJson(UUID.randomUUID(), slug, 5))).andExpect(status().isConflict());
        mvc.perform(put("/api/platform/tenants/{id}/license", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"plan\":\"pro\",\"maxUsers\":5,\"features\":[\"inventato\"],\"aiQuotaMonthly\":0}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(newTenantJson(UUID.randomUUID(), "Sigla Con Spazi", 5))).andExpect(status().isBadRequest());
    }

    @Test
    void suspendedCompanyIsBlockedUntilReactivated() throws Exception {
        mvc.perform(get("/api/me").with(JwtDiTest.user(existingTenant, "viewer"))).andExpect(status().isOk());

        mvc.perform(put("/api/platform/tenants/{id}", existingTenant).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Tenant base\",\"status\":\"suspended\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("suspended"));
        mvc.perform(get("/api/me").with(JwtDiTest.user(existingTenant, "viewer"))).andExpect(status().isForbidden());

        mvc.perform(put("/api/platform/tenants/{id}", existingTenant).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Tenant base\",\"status\":\"active\"}")).andExpect(status().isOk());
        mvc.perform(get("/api/me").with(JwtDiTest.user(existingTenant, "viewer"))).andExpect(status().isOk());
    }

    @Test
    void usersAreCreatedInTheCompanyWithinTheLicenseLimit() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(newTenantJson(id, "lim-" + id.toString().substring(0, 8), 2))).andExpect(status().isCreated());

        String user = "{\"username\":\"mario.rossi\",\"email\":\"mario@rossi.example\",\"firstName\":\"Mario\",\"lastName\":\"Rossi\",\"roles\":[\"admin\"]}";
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON).content(user))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.roles[0]").value("admin"))
                .andExpect(jsonPath("$.temporaryPassword").isString());
        // L'account admin creato con l'azienda occupa il primo utente acquistato: Mario è il secondo.
        assertThat(identity.users.get(id)).hasSize(2).allSatisfy(u -> assertThat(u.password()).hasSize(16));

        // Licenza da 2 utenti, entrambi usati: il terzo viene rifiutato.
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(user.replace("mario", "anna")))
                .andExpect(status().isConflict());

        // Ruolo non valido e utente di un'altra azienda.
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(user.replace("\"admin\"", "\"platform-admin\""))).andExpect(status().isBadRequest());
        // Ruoli multipli (5.12): due dello stesso gruppo, ruoli sconosciuti, doppioni e lista vuota no.
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(user.replace("[\"admin\"]", "[\"admin\",\"operator\"]"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(user.replace("[\"admin\"]", "[\"ruolo-inesistente\",\"altro-ruolo\"]"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/platform/tenants/{id}/users", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(user.replace("[\"admin\"]", "[]"))).andExpect(status().isBadRequest());
        String otherUser = identity.users.get(id).get(1).user().id();
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", id, otherUser).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"viewer\"]}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", id, otherUser).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"viewer\",\"viewer\"]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", existingTenant, otherUser).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isNotFound());

        // Nel registro niente password.
        String details = ContestoTenant.callAs(id, () -> jdbc.queryForObject(
                "select string_agg(details::text, ' ') from platform_audit where tenant_id = ?", String.class, id));
        assertThat(details).contains("mario.rossi").doesNotContainIgnoringCase("password\":");
    }

    // --- Ruoli personalizzati (ADR 0025) ----------------------------------------------------------

    private String createCompany(String prefix) throws Exception {
        UUID id = UUID.randomUUID();
        String slug = prefix + "-" + id.toString().substring(0, 6);
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(newTenantJson(id, slug, 5))).andExpect(status().isCreated());
        return id + "|" + slug;
    }

    private static final String ROLE_BODY = "{\"permissions\":[\"attachments:read\",\"assistant:use\"]}";

    @Test
    void customRolesAreCreatedReplacedListedAndAuditedWithoutUserData() throws Exception {
        String[] a = createCompany("acme").split("\\|");
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(ROLE_BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("contabile"))
                .andExpect(jsonPath("$.permissions[0]").value("assistant:use"));
        // Dalla voce 2.6 i ruoli personalizzati stanno solo nel database: il provider non viene toccato.
        assertThat(identity.roles).isEmpty();

        // Sostituzione dei permessi.
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"permissions\":[\"attachments:write\"]}"))
                // attachments:write implica attachments:read (stesse regole dell'API dell'azienda).
                .andExpect(status().isOk()).andExpect(jsonPath("$.permissions.length()").value(2));
        assertThat(identity.sessionsClosedFor).isEmpty();

        mvc.perform(get("/api/platform/tenants/{id}/roles", a[0]).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("contabile"))
                .andExpect(jsonPath("$[0].permissions[1]").value("attachments:write"));

        String details = ContestoTenant.callAs(UUID.fromString(a[0]), () -> jdbc.queryForObject(
                "select string_agg(action || details::text, ' ') from platform_audit where tenant_id = ?", String.class,
                UUID.fromString(a[0])));
        assertThat(details).contains("role.save", "contabile", "attachments:write");
    }

    @Test
    void invalidRoleNamesAndUnknownPermissionsAreRejected() throws Exception {
        String[] a = createCompany("acme").split("\\|");
        for (String bad : new String[] {"A", "Contabile", "x", "con.punto", "con_underscore"}) {
            mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], bad).with(admin())
                    .contentType(MediaType.APPLICATION_JSON).content(ROLE_BODY)).andExpect(status().isBadRequest());
        }
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"permissions\":[\"platform:admin\"]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"permissions\":[]}"))
                .andExpect(status().isBadRequest());
        assertThat(identity.roles).isEmpty();
    }

    @Test
    void aRoleOfOneCompanyCannotBeAssignedToTheUsersOfAnother() throws Exception {
        String[] a = createCompany("acme").split("\\|");
        String[] b = createCompany("beta").split("\\|");
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(ROLE_BODY)).andExpect(status().isOk());

        String userOfB = "{\"username\":\"anna.verdi\",\"email\":\"anna@verdi.example\",\"firstName\":\"Anna\",\"lastName\":\"Verdi\",\"roles\":[\"operator\",\"%s.contabile\"]}"
                .formatted(a[1]);
        // Creazione e aggiornamento di un utente di B con il ruolo di A: rifiutati.
        mvc.perform(post("/api/platform/tenants/{id}/users", b[0]).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(userOfB)).andExpect(status().isBadRequest());
        mvc.perform(post("/api/platform/tenants/{id}/users", b[0]).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(userOfB.replace("," + "\"" + a[1] + ".contabile\"", ""))).andExpect(status().isCreated());
        String userId = identity.users.get(UUID.fromString(b[0])).get(0).user().id();
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", b[0], userId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"roles\":[\"operator\",\"" + a[1] + ".contabile\"]}"))
                .andExpect(status().isBadRequest());
        // Un ruolo dell'azienda stessa ma inesistente: rifiutato dal provider.
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", b[0], userId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"roles\":[\"operator\",\"" + b[1] + ".fantasma\"]}"))
                .andExpect(status().isBadRequest());
        // I ruoli personalizzati si aggiungono a un ruolo base, non lo sostituiscono.
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", a[0], userId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"" + a[1] + ".contabile\"]}"))
                .andExpect(status().isBadRequest());
        // L'utente di B non è visibile da A: "non trovato".
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", a[0], userId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void anAssignedRoleCannotBeDeletedAndDeletionIsRepeatable() throws Exception {
        String[] a = createCompany("acme").split("\\|");
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(ROLE_BODY)).andExpect(status().isOk());
        String user = "{\"username\":\"mario.rossi\",\"email\":\"mario@rossi.example\",\"firstName\":\"Mario\",\"lastName\":\"Rossi\",\"roles\":[\"operator\",\"%s.contabile\"]}"
                .formatted(a[1]);
        mvc.perform(post("/api/platform/tenants/{id}/users", a[0]).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(user))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.roles.length()").value(2));

        mvc.perform(delete("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin()))
                .andExpect(status().isConflict());

        String userId = identity.users.get(UUID.fromString(a[0])).get(1).user().id();
        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", a[0], userId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin()))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/platform/tenants/{id}/roles/{n}", a[0], "contabile").with(admin()))
                .andExpect(status().isNoContent());
        assertThat(identity.roles).isEmpty();
        // Una sola voce di registro per la cancellazione effettiva.
        Integer deletions = ContestoTenant.callAs(UUID.fromString(a[0]), () -> jdbc.queryForObject(
                "select count(*) from platform_audit where tenant_id = ? and action = 'role.delete'", Integer.class,
                UUID.fromString(a[0])));
        assertThat(deletions).isEqualTo(1);
    }

    @Test
    void theCatalogListsPermissionsAndOnlyThePlatformAdminManagesRoles() throws Exception {
        mvc.perform(get("/api/platform/catalog").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.permissions[0]").value("assistant:use"))
                .andExpect(jsonPath("$.roles[0]").value("admin"));
        mvc.perform(get("/api/platform/tenants/{id}/roles", existingTenant)).andExpect(status().isUnauthorized());
    }

    @Test
    void companyEmployeesCannotReadThePlatformAuditOrOtherCompanies() {
        UUID other = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of(), 0);
        // Con il tenant nel contesto (sessione di un dipendente) si vede solo la propria azienda.
        List<UUID> visible = ContestoTenant.callAs(existingTenant,
                () -> tenants.findAll().stream().map(t -> t.getId()).toList());
        assertThat(visible).containsExactly(existingTenant).doesNotContain(other);
    }

    // --- Identità finta, in memoria ---------------------------------------------------------------

    record Stored(UtenteTenant user, String password) {
    }

    static class IdentitaFinta implements AmministrazioneIdentita {
        final Map<UUID, List<Stored>> users = new ConcurrentHashMap<>();
        /** Ruoli personalizzati per nome completo ({@code <sigla>.<nome>}), con i permessi. */
        final Map<String, Set<String>> roles = new ConcurrentHashMap<>();
        final List<String> sessionsClosedFor = new ArrayList<>();
        volatile boolean failCreate;
        /** Simula un provider non raggiungibile nella lettura degli utenti. */
        volatile boolean failList;

        @Override
        public List<UtenteTenant> listUsers(UUID tenantId, String slug) {
            if (failList) {
                throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.UNAVAILABLE, "Provider non raggiungibile");
            }
            return users.getOrDefault(tenantId, List.of()).stream().map(Stored::user).toList();
        }

        @Override
        public int countUsers(UUID tenantId) {
            return users.getOrDefault(tenantId, List.of()).size();
        }

        @Override
        public UtenteTenant createUser(UUID tenantId, String slug, NuovoUtenteTenant u, String temporaryPassword) {
            if (failCreate) {
                throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.UNAVAILABLE, "Provider non raggiungibile");
            }
            requireAssignable(slug, u.roles());
            UtenteTenant user = new UtenteTenant(UUID.randomUUID().toString(), u.username(), u.email(), u.firstName(),
                    u.lastName(), true, u.roles(), Instant.now());
            users.computeIfAbsent(tenantId, k -> new ArrayList<>()).add(new Stored(user, temporaryPassword));
            return user;
        }

        @Override
        public UtenteTenant updateUser(UUID tenantId, String slug, String userId, Boolean enabled, List<String> newRoles) {
            List<Stored> list = users.getOrDefault(tenantId, List.of());
            Stored found = list.stream().filter(st -> st.user().id().equals(userId)).findFirst()
                    .orElseThrow(() -> new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.NOT_FOUND, "Utente non trovato"));
            if (newRoles == null) {
                return found.user();
            }
            requireAssignable(slug, newRoles);
            UtenteTenant u = found.user();
            UtenteTenant updated = new UtenteTenant(u.id(), u.username(), u.email(), u.firstName(), u.lastName(),
                    u.enabled(), newRoles, u.createdAt());
            list.set(list.indexOf(found), new Stored(updated, found.password()));
            return updated;
        }

        @Override
        public void inviaInvito(UUID tenantId, String userId) {
        }

        @Override
        public void resetPassword(UUID tenantId, String userId, String temporaryPassword) {
            updateUser(tenantId, "ignorata", userId, null, null);
        }

        @Override
        public void eliminaAzienda(UUID tenantId, String slug) {
            users.remove(tenantId);
            roles.keySet().removeIf(name -> AmministrazioneIdentita.isRuoloDi(slug, name));
        }

        @Override
        public List<RuoloAziendale> listRoles(String slug) {
            return roles.entrySet().stream().filter(e -> AmministrazioneIdentita.isRuoloDi(slug, e.getKey()))
                    .map(e -> new RuoloAziendale(e.getKey(), e.getValue().stream().sorted().toList()))
                    .sorted(java.util.Comparator.comparing(RuoloAziendale::name)).toList();
        }

        @Override
        public RuoloAziendale saveRole(String slug, String name, Set<String> permissions) {
            if (!AmministrazioneIdentita.isRuoloDi(slug, name)) {
                throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.INVALID, "Nome non valido");
            }
            Set<String> before = roles.put(name, Set.copyOf(permissions));
            if (before != null && !before.equals(permissions)) {
                sessionsClosedFor.add(name);
            }
            return new RuoloAziendale(name, permissions.stream().sorted().toList());
        }

        @Override
        public boolean deleteRole(String slug, String name) {
            if (!AmministrazioneIdentita.isRuoloDi(slug, name)) {
                throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.INVALID, "Nome non valido");
            }
            if (!roles.containsKey(name)) {
                return false;
            }
            boolean assigned = users.values().stream().flatMap(List::stream)
                    .anyMatch(st -> st.user().roles().contains(name));
            if (assigned) {
                throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.CONFLICT, "Ruolo assegnato");
            }
            roles.remove(name);
            return true;
        }

        private void requireAssignable(String slug, List<String> wanted) {
            for (String role : wanted) {
                if (Ruolo.fromCode(role).isEmpty()
                        && (!AmministrazioneIdentita.isRuoloDi(slug, role) || !roles.containsKey(role))) {
                    throw new AmministrazioneIdentitaException(AmministrazioneIdentitaException.Kind.INVALID, "Ruolo non valido");
                }
            }
        }
    }

    @TestConfiguration
    static class IdentitaFintaConfig {
        @Bean
        @Primary
        IdentitaFinta fakeIdentity() {
            return new IdentitaFinta();
        }
    }
}
