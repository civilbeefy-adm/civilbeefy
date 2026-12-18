package it.civilbeefy.api.cantieri;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** Cantieri: permessi per sezione, isolamento tra tenant, ambito «assegnati» e idempotenza (voce 1.9). */
@AutoConfigureMockMvc
class CantiereControllerTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    RuoliAziendaService ruoli;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            assegna(t, "u-admin", "admin");
        }
        // Il capocantiere ha ambito «assegnati» nel modello standard (voce 1.9i).
        assegna(tenantA, "u-manager", "capocantiere");
    }

    private void assegna(UUID tenant, String utente, String codice) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                utente, tenant, codice));
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private static String corpo(String codice, String responsabile) {
        return """
                {"dati":{"code":"%s","name":"Ponte sul fiume","client":"Comune","amount":100000,"bidCost":80000,
                 "status":"running","progress":10,"managerId":%s,"costsManual":0,"invoicedManual":0,
                 "collectedManual":0,"thresholds":{}},
                 "appointments":{"rup":"Mario Bianchi"},"contacts":[{"role":"Direttore lavori","name":"Anna"}]}
                """.formatted(codice, responsabile == null ? "null" : "\"" + responsabile + "\"");
    }

    private void salva(UUID tenant, UUID id, String json) throws Exception {
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isOk());
    }

    @Test
    void upsertIsIdempotentAndListedByCode() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));
        salva(tenantA, id, corpo("C-01", null));

        mvc.perform(get("/api/sites").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].appointments.rup.name").value("Mario Bianchi"));
    }

    @Test
    void aTenantDoesNotSeeTheSitesOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));

        mvc.perform(get("/api/sites").with(admin(tenantB)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/sites/" + id).with(admin(tenantB))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/sites/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/sites/" + id).with(admin(tenantA))).andExpect(status().isOk());
    }

    @Test
    void deleteIsLogicalAndRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));
        mvc.perform(delete("/api/sites/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/sites/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/sites").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
        // Il codice del cantiere cancellato si può riusare.
        salva(tenantA, UUID.randomUUID(), corpo("C-01", null));
    }

    @Test
    void siteWithoutCodeIsAllowedAndEmptyCodesDoNotClash() throws Exception {
        salva(tenantA, UUID.randomUUID(), corpo("", null));
        salva(tenantA, UUID.randomUUID(), corpo("", null));
        mvc.perform(get("/api/sites").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].code").value(""));
    }

    @Test
    void duplicateCodeIsRejected() throws Exception {
        salva(tenantA, UUID.randomUUID(), corpo("C-01", null));
        mvc.perform(put("/api/sites/" + UUID.randomUUID()).with(admin(tenantA))
                        .contentType(MediaType.APPLICATION_JSON).content(corpo("C-01", null)))
                .andExpect(status().isConflict());
    }

    @Test
    void assignedScopeSeesOnlyOwnSites() throws Exception {
        UUID mio = UUID.randomUUID();
        UUID altro = UUID.randomUUID();
        salva(tenantA, mio, corpo("C-01", "u-manager"));
        salva(tenantA, altro, corpo("C-02", "u-altro"));
        JwtRequestPostProcessor manager = JwtDiTest.person(tenantA, "u-manager", "M", "m@example.com", "cantieri-elenco:view");

        mvc.perform(get("/api/sites").with(manager))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].code").value("C-01"));
        mvc.perform(get("/api/sites/" + altro).with(manager)).andExpect(status().isNotFound());
    }

    @Test
    void syncChangesSendOnlyVisibleSitesAndAlwaysTheDeletions() throws Exception {
        UUID mio = UUID.randomUUID();
        UUID altro = UUID.randomUUID();
        salva(tenantA, mio, corpo("C-01", "u-manager"));
        salva(tenantA, altro, corpo("C-02", "u-altro"));
        salva(tenantB, UUID.randomUUID(), corpo("C-99", null));
        JwtRequestPostProcessor manager = JwtDiTest.person(tenantA, "u-manager", "M", "m@example.com", "cantieri-elenco:view");

        // Ambito «tutti»: entrambi i cantieri del proprio tenant, nessuno dell'altro.
        mvc.perform(get("/api/sync/changes").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.sites.length()").value(2))
                .andExpect(jsonPath("$.entities.sites[?(@.data.code == 'C-99')]").isEmpty());
        // Ambito «assegnati»: solo il proprio.
        mvc.perform(get("/api/sync/changes").with(manager))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.sites.length()").value(1))
                .andExpect(jsonPath("$.entities.sites[0].id").value(mio.toString()))
                .andExpect(jsonPath("$.entities.sites[0].data.code").value("C-01"));
        // Senza permesso di lettura dei cantieri: nessuna voce «sites».
        mvc.perform(get("/api/sync/changes").with(JwtDiTest.person(tenantA, "u-x", "X", "x@example.com", "altro:view")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.sites").doesNotExist());

        // La cancellazione arriva anche a chi non ha più il cantiere nel proprio ambito, senza dati.
        mvc.perform(delete("/api/sites/" + mio).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/sync/changes").with(manager))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.sites.length()").value(1))
                .andExpect(jsonPath("$.entities.sites[0].id").value(mio.toString()))
                .andExpect(jsonPath("$.entities.sites[0].deleted").value(true))
                .andExpect(jsonPath("$.entities.sites[0].data").doesNotExist());
    }

    @Test
    void workersSeeOnlyTheSiteTheirRecordIsAssignedTo() throws Exception {
        // Modello standard dell'operaio: ambito «assegnati» (voce 1.9i), nessun UPDATE sul ruolo.
        UUID suo = UUID.randomUUID();
        UUID altro = UUID.randomUUID();
        salva(tenantA, suo, corpo("C-01", null));
        salva(tenantA, altro, corpo("C-02", null));
        assegna(tenantA, "u-op", "operaio");
        JwtRequestPostProcessor operaio = JwtDiTest.person(tenantA, "u-op", "O", "o@example.com", "cantieri-elenco:view");
        mvc.perform(get("/api/sites").with(operaio)).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        ContestoTenant.runAs(tenantA, () -> jdbc.update("INSERT INTO workers (id, tenant_id, first_name, last_name, "
                + "user_id, site_id) VALUES (?, ?, 'Mario', 'Rossi', 'u-op', ?)", UUID.randomUUID(), tenantA, suo));
        mvc.perform(get("/api/sites").with(operaio)).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].code").value("C-01"));
        mvc.perform(get("/api/sites/" + altro).with(operaio)).andExpect(status().isNotFound());
    }

    @Test
    void sectionPermissionsAreEnforced() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));
        JwtRequestPostProcessor soloNomine = JwtDiTest.person(tenantA, "u-admin", "A", "a@example.com",
                "cantieri-elenco:view", "cantieri-nomine:edit");

        mvc.perform(put("/api/sites/" + id).with(soloNomine).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"appointments\":{\"rup\":\"Nuovo\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.appointments.rup.name").value("Nuovo"));
        mvc.perform(put("/api/sites/" + id).with(soloNomine).contentType(MediaType.APPLICATION_JSON)
                        .content(corpo("C-01", null)))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/sites/" + id).with(soloNomine)).andExpect(status().isForbidden());
    }

    private void inRubrica(UUID tenant, String utente, String nome) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO app_users (tenant_id, user_id, username, name, email, roles) VALUES (?, ?, ?, ?, ?, ?)",
                tenant, utente, utente, nome, utente + "@example.com", new String[] { "capocantiere" }));
    }

    @Test
    void appointmentsTakeNameOrUserAndCapocantiereBecomesManager() throws Exception {
        inRubrica(tenantA, "u-capo", "Luca Rossi");
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));

        mvc.perform(put("/api/sites/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"appointments\":{\"capocantiere\":{\"name\":\"Luca Rossi\",\"user_id\":\"u-capo\"},"
                                + "\"rup\":\"Esterno\",\"dl\":{\"name\":\" \"}}}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.appointments.capocantiere.user_id").value("u-capo"))
                .andExpect(jsonPath("$.appointments.rup.name").value("Esterno"))
                .andExpect(jsonPath("$.appointments.dl").doesNotExist())
                .andExpect(jsonPath("$.managerId").value("u-capo"));
    }

    @Test
    void appointmentWithUnknownOrOtherTenantUserIsRejected() throws Exception {
        inRubrica(tenantB, "u-altro", "Altro Tenant");
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("C-01", null));

        mvc.perform(put("/api/sites/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"appointments\":{\"capocantiere\":{\"name\":\"X\",\"user_id\":\"u-altro\"}}}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void peopleListNeedsPermissionAndExposesOnlyIdAndName() throws Exception {
        inRubrica(tenantA, "u-capo", "Luca Rossi");
        inRubrica(tenantB, "u-altro", "Altro Tenant");

        mvc.perform(get("/api/sites/people").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value("u-capo"))
                .andExpect(jsonPath("$[0].name").value("Luca Rossi"))
                .andExpect(jsonPath("$[0].email").doesNotExist());
        mvc.perform(get("/api/sites/people").with(JwtDiTest.person(tenantA, "u-x", "X", "x@example.com",
                        "cantieri-elenco:view")))
                .andExpect(status().isForbidden());
    }
}
