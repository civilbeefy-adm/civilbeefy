package it.civilbeefy.api.materiali;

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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/** Materiale usato e giacenza (voce 1.14c): chi scrive, chi corregge, giacenza, isolamento, idempotenza. */
@AutoConfigureMockMvc
class MaterialeUsatoControllerTest extends TestIntegrazioneBase {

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
    UUID sito;
    UUID tubo;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            // Ambito «tutti» dal ruolo nel database (come i modelli standard); i permessi arrivano dal token.
            for (String utente : new String[] { "u-admin", "u-cc", "u-mario", "u-luca" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-1","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        tubo = UUID.randomUUID();
        mvc.perform(put("/api/materials/" + tubo).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Tubo PVC 110\",\"unit\":\"m\",\"unitCost\":3.2}")).andExpect(status().isOk());
        // Un carico da DDT confermato (lo scrive il servizio dei DDT): 100 m arrivati in cantiere.
        ContestoTenant.runAs(tenantA, () -> jdbc.update("""
                INSERT INTO material_movements (id, tenant_id, site_id, material_id, kind, quantity, movement_date)
                VALUES (?, ?, ?, ?, 'in', 100, DATE '2026-12-01')
                """, UUID.randomUUID(), tenantA, sito, tubo));
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private JwtRequestPostProcessor operaio(String sub) {
        return JwtDiTest.person(tenantA, sub, "Operaio", "o@example.com", "materiali-usato:view",
                "materiali-usato:edit");
    }

    private JwtRequestPostProcessor capocantiere() {
        return JwtDiTest.person(tenantA, "u-cc", "Capo", "c@example.com", "materiali-ddt:view", "materiali-ddt:edit",
                "materiali-elenco:view");
    }

    private ResultActions usa(JwtRequestPostProcessor chi, UUID id, String quantita) throws Exception {
        return mvc.perform(put("/api/material-movements/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","materialId":"%s","quantity":%s,"movementDate":"2026-12-10","note":"Scarico"}
                        """.formatted(sito, tubo, quantita)));
    }

    @Test
    void usedMaterialLowersTheStockAndIsIdempotent() throws Exception {
        UUID id = UUID.randomUUID();
        usa(operaio("u-mario"), id, "30").andExpect(status().isOk());
        usa(operaio("u-mario"), id, "30").andExpect(status().isOk());
        mvc.perform(get("/api/materials").with(operaio("u-mario")).param("siteId", sito.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].quantityIn").value(100))
                .andExpect(jsonPath("$[0].quantityUsed").value(30))
                .andExpect(jsonPath("$[0].quantityStock").value(70))
                .andExpect(jsonPath("$[0].unitCost").doesNotExist());
    }

    @Test
    void workersSeeAndFixOnlyTheirOwnTheSiteManagerFixesAll() throws Exception {
        UUID id = UUID.randomUUID();
        usa(operaio("u-mario"), id, "10").andExpect(status().isOk());
        mvc.perform(get("/api/material-movements").with(operaio("u-luca"))).andExpect(jsonPath("$.length()").value(0));
        usa(operaio("u-luca"), id, "5").andExpect(status().isNotFound());
        mvc.perform(get("/api/material-movements").with(capocantiere())).andExpect(jsonPath("$.length()").value(1));
        usa(capocantiere(), id, "12").andExpect(status().isOk()).andExpect(jsonPath("$.quantity").value(12));
        usa(operaio("u-mario"), UUID.randomUUID(), "0").andExpect(status().isBadRequest());
    }

    @Test
    void loadsFromDeliveryNotesCannotBeTouchedFromHere() throws Exception {
        UUID carico = ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT id FROM material_movements WHERE kind = 'in'", UUID.class));
        usa(capocantiere(), carico, "1").andExpect(status().isConflict());
        mvc.perform(delete("/api/material-movements/" + carico).with(capocantiere())).andExpect(status().isConflict());
    }

    @Test
    void deleteIsRepeatableAndTenantsAreIsolated() throws Exception {
        UUID id = UUID.randomUUID();
        usa(operaio("u-mario"), id, "10").andExpect(status().isOk());
        mvc.perform(get("/api/material-movements").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete("/api/material-movements/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/material-movements").with(capocantiere())).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(delete("/api/material-movements/" + id).with(operaio("u-mario"))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/material-movements/" + id).with(operaio("u-mario"))).andExpect(status().isNoContent());
        mvc.perform(get("/api/material-movements").with(capocantiere())).andExpect(jsonPath("$.length()").value(0));
    }
}
