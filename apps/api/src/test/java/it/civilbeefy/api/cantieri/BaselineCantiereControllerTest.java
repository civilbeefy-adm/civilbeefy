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

/** Baseline del cantiere: upsert e DELETE idempotenti, validazione, isolamento, permessi e limite (voce 1.10d). */
@AutoConfigureMockMvc
class BaselineCantiereControllerTest extends TestIntegrazioneBase {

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
    UUID cantiere;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, 'u-admin', id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'", t));
        }
        cantiere = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + cantiere).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-01","name":"Ponte","amount":1,"bidCost":1,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private static String baseline(UUID sito, String nome, String righe) {
        return """
                {"siteId":"%s","name":"%s","tasks":[%s]}
                """.formatted(sito, nome, righe);
    }

    private static String riga(UUID id, String inizio, String fine) {
        return """
                {"id":"%s","name":"Scavi","startDate":"%s","endDate":"%s"}
                """.formatted(id, inizio, fine);
    }

    @Test
    void upsertAndDeleteAreIdempotent() throws Exception {
        UUID id = UUID.randomUUID();
        String corpo = baseline(cantiere, "Offerta", riga(UUID.randomUUID(), "2026-01-05", "2026-01-30"));
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/site-baselines/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                    .content(corpo)).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Offerta"));
        }
        mvc.perform(get("/api/site-baselines").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].tasks[0].startDate").value("2026-01-05"));
        for (int i = 0; i < 2; i++) {
            mvc.perform(delete("/api/site-baselines/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        }
        mvc.perform(get("/api/site-baselines").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void invalidDataIsRejected() throws Exception {
        UUID x = UUID.randomUUID();
        for (String corpo : new String[] {
                baseline(cantiere, "", riga(x, "2026-01-05", "2026-01-30")),
                baseline(cantiere, "Fine prima dell'inizio", riga(x, "2026-02-05", "2026-01-30")),
                baseline(cantiere, "Data impossibile", riga(x, "2026-02-31", "2026-03-01")) }) {
            mvc.perform(put("/api/site-baselines/" + UUID.randomUUID()).with(admin(tenantA))
                    .contentType(MediaType.APPLICATION_JSON).content(corpo)).andExpect(status().isBadRequest());
        }
    }

    @Test
    void aTenantCannotSeeOrWriteTheBaselinesOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/site-baselines/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(baseline(cantiere, "Offerta", ""))).andExpect(status().isOk());
        mvc.perform(get("/api/site-baselines").param("siteId", cantiere.toString()).with(admin(tenantB)))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/site-baselines/" + UUID.randomUUID()).with(admin(tenantB))
                .contentType(MediaType.APPLICATION_JSON).content(baseline(cantiere, "X", "")))
                .andExpect(status().isNotFound());
        // La cancellazione di un altro tenant non rivela nulla e non cancella.
        mvc.perform(delete("/api/site-baselines/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-baselines").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void aBaselineDoesNotChangeSite() throws Exception {
        UUID altro = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + altro).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-02","name":"Galleria","amount":1,"bidCost":1,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/site-baselines/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(baseline(cantiere, "Offerta", ""))).andExpect(status().isOk());
        mvc.perform(put("/api/site-baselines/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(baseline(altro, "Offerta", ""))).andExpect(status().isConflict());
    }

    @Test
    void thereIsALimitPerSite() throws Exception {
        for (int i = 0; i < BaselineCantiereService.MASSIMO_PER_CANTIERE; i++) {
            mvc.perform(put("/api/site-baselines/" + UUID.randomUUID()).with(admin(tenantA))
                    .contentType(MediaType.APPLICATION_JSON).content(baseline(cantiere, "B" + i, "")))
                    .andExpect(status().isOk());
        }
        mvc.perform(put("/api/site-baselines/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content(baseline(cantiere, "Una di troppo", "")))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void viewersReadButCannotWrite() throws Exception {
        UUID assegnato = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + assegnato).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-77","name":"Ponte","amount":1,"bidCost":1,"status":"running","progress":0,
                 "managerId":"u-lettore","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        JwtRequestPostProcessor lettore = JwtDiTest.person(tenantA, "u-lettore", "L", "l@example.com", "gantt-confronto:view");
        mvc.perform(get("/api/site-baselines").param("siteId", assegnato.toString()).with(lettore)).andExpect(status().isOk());
        mvc.perform(put("/api/site-baselines/" + UUID.randomUUID()).with(lettore)
                .contentType(MediaType.APPLICATION_JSON).content(baseline(assegnato, "X", ""))).andExpect(status().isForbidden());
        mvc.perform(get("/api/site-baselines").param("siteId", assegnato.toString())
                .with(JwtDiTest.person(tenantA, "u-nessuno", "N", "n@example.com", "gantt-diagramma:view")))
                .andExpect(status().isForbidden());
    }
}
