package it.civilbeefy.api.utenti;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.RuoloAziendale;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.licenze.LicenzaRepository;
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
import org.springframework.transaction.support.TransactionTemplate;

/** Gestione utenti da parte dell'azienda (voce 5.4): permessi, isolamento tra aziende, limiti, disattivazione. */
@AutoConfigureMockMvc
@Import(UtentiAziendaApiTest.IdentitaFintaConfig.class)
class UtentiAziendaApiTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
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
    @Autowired
    RuoliAziendaService provisioning;

    UUID acme;
    UUID beta;
    String adminAcme;
    String adminBeta;

    @BeforeEach
    void setUp() {
        identity.reset();
        acme = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        beta = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        adminAcme = identity.add(acme, "ada", List.of("admin")).id();
        adminBeta = identity.add(beta, "bruno", List.of("admin")).id();
        // Dalla voce 2.7 i ruoli stanno nel database: il primo amministratore è titolare del ruolo di sistema.
        for (UUID t : List.of(acme, beta)) {
            ContestoTenant.runAs(t, () -> provisioning.assicuraRuoli(t));
        }
        daiRuoli(acme, adminAcme, "admin");
        daiRuoli(beta, adminBeta, "admin");
    }

    /** Assegna nel database i ruoli (codici) all'utente, come dopo il backfill. */
    void daiRuoli(UUID tenant, String userId, String... codici) {
        for (String codice : codici) {
            ContestoTenant.runAs(tenant, () -> jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                    + "SELECT ?, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?", tenant, userId, tenant, codice));
        }
    }

    void ruoloPersonalizzato(UUID tenant, String codice, String... permessi) {
        ContestoTenant.runAs(tenant, () -> {
            UUID id = UUID.randomUUID();
            jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind, data_scope) "
                    + "VALUES (?, ?, ?, ?, 'custom', 'all')", id, tenant, codice, "Ruolo " + codice);
            for (String p : permessi) {
                jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) VALUES (?, ?, ?)",
                        tenant, id, p);
            }
        });
    }

    List<String> ruoliDb(UUID tenant, String userId) {
        return ContestoTenant.callAs(tenant, () -> jdbc.queryForList("SELECT r.code FROM user_roles ur JOIN tenant_roles r "
                + "ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE ur.tenant_id = ? AND ur.user_id = ? "
                + "ORDER BY r.code", String.class, tenant, userId));
    }

    org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor as(
            UUID tenant, String userId, String... roles) {
        return JwtDiTest.person(tenant, userId, "Utente", "u@example.com", roles);
    }

    static String invito(String username, String... roles) {
        String list = String.join("\",\"", roles);
        return """
                {"username":"%s","email":"%s@example.com","firstName":"Nome","lastName":"Cognome","roles":["%s"]}
                """.formatted(username, username, list);
    }

    int audit(UUID tenant, String sql) {
        Integer count = ContestoTenant.callAs(tenant, () -> jdbc.queryForObject(sql, Integer.class));
        return count == null ? 0 : count;
    }

    @Test
    void onlyWhoCanManageUsersEntersTheirManagement() throws Exception {
        mvc.perform(get("/api/users")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/users").with(as(acme, "u1", "operator"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/users").with(as(acme, "u1", "viewer")).contentType(MediaType.APPLICATION_JSON)
                .content(invito("mario", "operator"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/users").with(as(acme, adminAcme, "admin"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void inviteCreatesTheUserWithoutPasswordSendsTheLinkAndLeavesAnAuditTrail() throws Exception {
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "operator")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.username").value("mario"))
                .andExpect(jsonPath("$.invitoInviato").value(true))
                .andExpect(jsonPath("$..password").doesNotExist())
                .andExpect(jsonPath("$..temporaryPassword").doesNotExist());
        UtenteTenant created = identity.find(acme, "mario");
        assertThat(identity.passwords.get(created.id())).isNull();
        assertThat(identity.invitati).containsExactly(created.id());
        // La RLS mostra solo le righe del tenant corrente: si legge nel contesto dell'azienda.
        assertThat(audit(acme, "SELECT count(*) FROM audit_utenti WHERE action = 'user.invite'")).isEqualTo(1);
        assertThat(ContestoTenant.callAs(acme, () -> jdbc.queryForList("SELECT details::text FROM audit_utenti", String.class))
                .toString()).doesNotContain("assword");
        assertThat(audit(beta, "SELECT count(*) FROM audit_utenti")).as("un'altra azienda non vede il registro").isZero();
    }

    @Test
    void aCompanyNeitherSeesNorChangesTheUsersOfAnother() throws Exception {
        UtenteTenant ofBeta = identity.add(beta, "carla", List.of("operator"));
        mvc.perform(get("/api/users").with(as(acme, adminAcme, "admin")))
                .andExpect(jsonPath("$[?(@.username == 'carla')]").isEmpty());
        mvc.perform(put("/api/users/{id}", ofBeta.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/users/{id}/invite", ofBeta.id()).with(as(acme, adminAcme, "admin")))
                .andExpect(status().isNotFound());
        assertThat(identity.find(beta, "carla").enabled()).isTrue();
        assertThat(identity.sessionsClosedFor).isEmpty();
    }

    @Test
    void aCompanyCannotAssignTheCustomRolesOfAnother() throws Exception {
        ruoloPersonalizzato(beta, "contabile", "attachments:read");
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "operator", "contabile")))
                .andExpect(status().isBadRequest());
        assertThat(identity.users.getOrDefault(acme, List.of())).hasSize(1);
        mvc.perform(get("/api/users/roles").with(as(acme, adminAcme, "admin")))
                .andExpect(jsonPath("$[?(@.code == 'contabile')]").isEmpty());
    }

    @Test
    void theRoleSelectorReadsTheCompanyRolesFromTheDatabase() throws Exception {
        ruoloPersonalizzato(acme, "contabile", "attachments:read");
        mvc.perform(get("/api/users/roles").with(as(acme, adminAcme, "admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code == 'admin')].kind").value("system"))
                .andExpect(jsonPath("$[?(@.code == 'admin')].label").value("Amministratore"))
                .andExpect(jsonPath("$[?(@.code == 'capocantiere')].kind").value("standard"))
                .andExpect(jsonPath("$[?(@.code == 'contabile')].kind").value("custom"))
                .andExpect(jsonPath("$[?(@.code == 'contabile')].label").value("Ruolo contabile"))
                // Il selettore non porta i permessi né i conteggi: solo ciò che serve a sceglierlo.
                .andExpect(jsonPath("$[0].permissions").doesNotExist());
        mvc.perform(get("/api/users/roles").with(as(acme, "u1", "operator"))).andExpect(status().isForbidden());
    }

    @Test
    void theListShowsTheRolesOfTheDatabaseNotThoseOfTheProvider() throws Exception {
        UtenteTenant mario = identity.add(acme, "mario", List.of("viewer"));
        daiRuoli(acme, mario.id(), "manager", "caposquadra");
        mvc.perform(get("/api/users").with(as(acme, adminAcme, "admin")))
                .andExpect(jsonPath("$[?(@.username == 'mario')].roles[0]").value("caposquadra"))
                .andExpect(jsonPath("$[?(@.username == 'mario')].roles[1]").value("manager"))
                .andExpect(jsonPath("$[?(@.username == 'ada')].roles[0]").value("admin"));
    }

    @Test
    void aUserCanHaveSeveralRolesAndTheProviderOnlyGetsOneBaseRole() throws Exception {
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "operator", "viewer", "caposquadra")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.roles.length()").value(3));
        UtenteTenant created = identity.find(acme, "mario");
        assertThat(ruoliDb(acme, created.id())).containsExactly("caposquadra", "operator", "viewer");
        assertThat(created.roles()).as("al provider va un solo ruolo base, il più alto").containsExactly("operator");

        // Solo ruoli non base: il provider riceve comunque un ruolo base valido (il minimo).
        mvc.perform(put("/api/users/{id}", created.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"manager\",\"caposquadra\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles[0]").value("caposquadra"))
                .andExpect(jsonPath("$.roles[1]").value("manager"));
        assertThat(ruoliDb(acme, identity.find(acme, "mario").id())).containsExactly("caposquadra", "manager");
        assertThat(identity.find(acme, "mario").roles()).containsExactly("viewer");

        // Ripetere lo stesso insieme non scrive altro nel registro.
        int prima = audit(acme, "SELECT count(*) FROM audit_ruoli WHERE source = 'tenant_admin'");
        mvc.perform(put("/api/users/{id}", created.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"caposquadra\",\"manager\"]}"))
                .andExpect(status().isOk());
        assertThat(audit(acme, "SELECT count(*) FROM audit_ruoli WHERE source = 'tenant_admin'")).isEqualTo(prima);
    }

    @Test
    void roleChangesAreAuditedAsTheCompanyAdministratorWithoutPersonalData() throws Exception {
        UtenteTenant mario = identity.add(acme, "mario", List.of("viewer"));
        mvc.perform(put("/api/users/{id}", mario.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isOk());
        assertThat(audit(acme, "SELECT count(*) FROM audit_ruoli WHERE source = 'tenant_admin' AND action = 'role.assign'"))
                .isEqualTo(1);
        assertThat(audit(acme, "SELECT count(*) FROM audit_utenti WHERE action = 'user.role'")).isEqualTo(1);
        assertThat(ContestoTenant.callAs(acme, () -> jdbc.queryForList("SELECT details::text FROM audit_utenti",
                String.class)).toString()).doesNotContain("assword").doesNotContain("@example.com");
    }

    @Test
    void rolesNeedToExistAndCannotBeEmptyOrRepeated() throws Exception {
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "inventato"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "operator", "operator"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"mario\",\"email\":\"m@example.com\",\"firstName\":\"M\","
                                + "\"lastName\":\"R\",\"roles\":[]}")).andExpect(status().isBadRequest());
        UtenteTenant luigi = identity.add(acme, "luigi", List.of("viewer"));
        mvc.perform(put("/api/users/{id}", luigi.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"inventato\"]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/users/{id}", luigi.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[]}"))
                .andExpect(status().isBadRequest());
        assertThat(identity.users.get(acme)).hasSize(2);
        assertThat(ruoliDb(acme, luigi.id())).isEmpty();
    }

    @Test
    void whoManagesUsersCannotGrantMoreThanTheyHave() throws Exception {
        // Un capocantiere ha users:manage ma non i permessi di direzione né il ruolo di sistema.
        String capo = identity.add(acme, "capo", List.of("viewer")).id();
        mvc.perform(post("/api/users").with(as(acme, capo, "users:manage", "cantieri-elenco:view", "maestranze-personale:view"))
                        .contentType(MediaType.APPLICATION_JSON).content(invito("mario", "manager")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/users").with(as(acme, capo, "users:manage", "cantieri-elenco:view", "maestranze-personale:view"))
                        .contentType(MediaType.APPLICATION_JSON).content(invito("mario", "admin")))
                .andExpect(status().isForbidden());
        assertThat(identity.users.get(acme)).as("nessun utente creato a metà").hasSize(2);
        // Anche i ruoli con permessi che non ha sono rifiutati: operaio (maestranze-ore) e responsabile (home-numeri).
        mvc.perform(post("/api/users").with(as(acme, capo, "users:manage", "cantieri-elenco:view", "maestranze-personale:view"))
                        .contentType(MediaType.APPLICATION_JSON).content(invito("mario", "operaio")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/users").with(as(acme, capo, "users:manage", "cantieri-elenco:view", "maestranze-personale:view"))
                        .contentType(MediaType.APPLICATION_JSON).content(invito("mario", "responsabile")))
                .andExpect(status().isForbidden());
        // Un ruolo con solo permessi che ha, invece, lo può dare.
        ruoloPersonalizzato(acme, "visore", "cantieri-elenco:view");
        mvc.perform(post("/api/users").with(as(acme, capo, "users:manage", "cantieri-elenco:view", "maestranze-personale:view"))
                        .contentType(MediaType.APPLICATION_JSON).content(invito("mario", "visore")))
                .andExpect(status().isCreated());
    }

    @Test
    void theLastHolderOfTheSystemRoleKeepsIt() throws Exception {
        UtenteTenant second = identity.add(acme, "secondo", List.of("admin"));
        daiRuoli(acme, second.id(), "admin");
        // Ada toglie il ruolo di sistema al secondo: resta lei.
        mvc.perform(put("/api/users/{id}", second.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isOk());
        assertThat(ruoliDb(acme, second.id())).containsExactly("operator");
        // Nessuno può togliere il ruolo all'ultimo titolare: né lui stesso né un altro.
        mvc.perform(put("/api/users/{id}", adminAcme).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isConflict());
        assertThat(ruoliDb(acme, adminAcme)).containsExactly("admin");
    }

    @Test
    void aCompanyCannotChangeTheRolesOfTheUsersOfAnother() throws Exception {
        UtenteTenant ofBeta = identity.add(beta, "carla", List.of("viewer"));
        mvc.perform(put("/api/users/{id}", ofBeta.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isNotFound());
        assertThat(ruoliDb(beta, ofBeta.id())).isEmpty();
        assertThat(ruoliDb(acme, ofBeta.id())).isEmpty();
    }

    @Test
    void theUserLimitOfThePlanApplies() throws Exception {
        for (int i = 0; i < 9; i++) {
            identity.add(acme, "u" + i, List.of("viewer"));
        }
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("troppo", "viewer")))
                .andExpect(status().isConflict());
    }

    @Test
    void disablingIsIdempotentAndClosesSessionsOnce() throws Exception {
        UtenteTenant worker = identity.add(acme, "mario", List.of("operator"));
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/users/{id}", worker.id()).with(as(acme, adminAcme, "admin"))
                            .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        }
        assertThat(identity.sessionsClosedFor).containsExactly(worker.id());
        assertThat(audit(acme, "SELECT count(*) FROM audit_utenti WHERE action = 'user.disable'")).isEqualTo(1);
        mvc.perform(put("/api/users/{id}", worker.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(jsonPath("$.enabled").value(true));
    }

    @Test
    void anAdminCannotLockTheCompanyOut() throws Exception {
        // Non può disattivarsi né togliersi il ruolo, anche se c'è un altro amministratore.
        UtenteTenant second = identity.add(acme, "secondo", List.of("admin"));
        daiRuoli(acme, second.id(), "admin");
        mvc.perform(put("/api/users/{id}", adminAcme).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/users/{id}", adminAcme).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"operator\"]}"))
                .andExpect(status().isConflict());
        // L'ultimo amministratore attivo non si toglie nemmeno da un altro: disattivo il secondo, poi provo sul primo.
        mvc.perform(put("/api/users/{id}", second.id()).with(as(acme, adminAcme, "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/users/{id}", adminAcme).with(as(acme, second.id(), "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isConflict());
        assertThat(identity.find(acme, "ada").enabled()).isTrue();
    }

    @Test
    void anInviteIsNotResentToADisabledUser() throws Exception {
        UtenteTenant gone = identity.add(acme, "ex", List.of("operator"));
        mvc.perform(put("/api/users/{id}", gone.id()).with(as(acme, adminAcme, "admin"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}")).andExpect(status().isOk());
        mvc.perform(post("/api/users/{id}/invite", gone.id()).with(as(acme, adminAcme, "admin")))
                .andExpect(status().isConflict());
        assertThat(identity.invitati).isEmpty();
    }

    @Test
    void ifTheMailFailsTheUserExistsAndTheInviteCanBeResent() throws Exception {
        identity.mailDown = true;
        mvc.perform(post("/api/users").with(as(acme, adminAcme, "admin")).contentType(MediaType.APPLICATION_JSON)
                        .content(invito("mario", "operator")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.invitoInviato").value(false))
                .andExpect(jsonPath("$.errore").value("Invito non inviato"));
        UtenteTenant created = identity.find(acme, "mario");
        identity.mailDown = false;
        mvc.perform(post("/api/users/{id}/invite", created.id()).with(as(acme, adminAcme, "admin")))
                .andExpect(status().isNoContent());
        assertThat(identity.invitati).containsExactly(created.id());
    }


    static class IdentitaFinta implements AmministrazioneIdentita {
        final Map<UUID, List<UtenteTenant>> users = new ConcurrentHashMap<>();
        final Map<String, String> passwords = new ConcurrentHashMap<>();
        final Map<String, Set<String>> roles = new ConcurrentHashMap<>();
        final List<String> sessionsClosedFor = new ArrayList<>();
        final List<String> invitati = new ArrayList<>();
        boolean mailDown;

        void reset() {
            users.clear();
            passwords.clear();
            roles.clear();
            sessionsClosedFor.clear();
            invitati.clear();
            mailDown = false;
        }

        UtenteTenant add(UUID tenantId, String username, List<String> userRoles) {
            UtenteTenant u = new UtenteTenant(UUID.randomUUID().toString(), username, username + "@example.com", "N", "C",
                    true, userRoles, Instant.now());
            users.computeIfAbsent(tenantId, k -> new ArrayList<>()).add(u);
            return u;
        }

        UtenteTenant find(UUID tenantId, String username) {
            return users.get(tenantId).stream().filter(u -> u.username().equals(username)).findFirst().orElseThrow();
        }

        @Override
        public List<UtenteTenant> listUsers(UUID tenantId, String slug) {
            return List.copyOf(users.getOrDefault(tenantId, List.of()));
        }

        @Override
        public int countUsers(UUID tenantId) {
            return users.getOrDefault(tenantId, List.of()).size();
        }

        @Override
        public UtenteTenant createUser(UUID tenantId, String slug, NuovoUtenteTenant u, String temporaryPassword) {
            requireAssignable(slug, u.roles());
            UtenteTenant created = add(tenantId, u.username(), u.roles());
            if (temporaryPassword != null) {
                passwords.put(created.id(), temporaryPassword);
            }
            return created;
        }

        @Override
        public UtenteTenant updateUser(UUID tenantId, String slug, String userId, Boolean enabled, List<String> newRoles) {
            List<UtenteTenant> list = users.getOrDefault(tenantId, List.of());
            UtenteTenant u = list.stream().filter(x -> x.id().equals(userId)).findFirst()
                    .orElseThrow(() -> new AmministrazioneIdentitaException(Kind.NOT_FOUND, "Utente non trovato"));
            if (newRoles != null) {
                requireAssignable(slug, newRoles);
            }
            boolean nowEnabled = enabled == null ? u.enabled() : enabled;
            if (enabled != null && !enabled && u.enabled()) {
                sessionsClosedFor.add(userId);
            }
            UtenteTenant updated = new UtenteTenant(u.id(), u.username(), u.email(), u.firstName(), u.lastName(),
                    nowEnabled, newRoles == null ? u.roles() : newRoles, u.createdAt());
            list.set(list.indexOf(u), updated);
            return updated;
        }

        @Override
        public void inviaInvito(UUID tenantId, String userId) {
            updateUser(tenantId, "ignorata", userId, null, null);
            if (mailDown) {
                throw new AmministrazioneIdentitaException(Kind.UNAVAILABLE, "Invito non inviato");
            }
            invitati.add(userId);
        }

        @Override
        public void resetPassword(UUID tenantId, String userId, String temporaryPassword) {
        }

        @Override
        public void eliminaAzienda(UUID tenantId, String slug) {
        }

        @Override
        public List<RuoloAziendale> listRoles(String slug) {
            return roles.entrySet().stream().filter(e -> AmministrazioneIdentita.isRuoloDi(slug, e.getKey()))
                    .map(e -> new RuoloAziendale(e.getKey(), e.getValue().stream().sorted().toList()))
                    .sorted(Comparator.comparing(RuoloAziendale::name)).toList();
        }

        @Override
        public RuoloAziendale saveRole(String slug, String name, Set<String> permissions) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean deleteRole(String slug, String name) {
            throw new UnsupportedOperationException();
        }

        private void requireAssignable(String slug, List<String> wanted) {
            for (String role : wanted) {
                if (Ruolo.fromCode(role).isEmpty()
                        && (!AmministrazioneIdentita.isRuoloDi(slug, role) || !roles.containsKey(role))) {
                    throw new AmministrazioneIdentitaException(Kind.INVALID, "Ruolo non valido");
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
