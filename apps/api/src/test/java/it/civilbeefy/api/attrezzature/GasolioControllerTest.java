package it.civilbeefy.api.attrezzature;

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

/**
 * Registro gasolio (voce 1.16d): giacenza tra zero e la capacità, rifornimenti solo ai mezzi con scheda sul cantiere,
 * prezzo solo a chi ha {@code fuel:price}, isolamento tra aziende, cancellazione ripetibile, costo nei costi
 * industriali (litri × prezzo dei carichi).
 */
@AutoConfigureMockMvc
class GasolioControllerTest extends TestIntegrazioneBase {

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
    UUID escavatore;
    UUID cisterna;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-op", "u-amm" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = cantiere(tenantA);
        escavatore = attrezzatura("""
                {"name":"Escavatore 14 t","origin":"owned","detailed":true,"quantity":1,"hourlyCost":45}
                """);
        mvc.perform(put("/api/equipment-assignments/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"equipmentId":"%s","siteId":"%s","quantity":1}
                        """.formatted(escavatore, sito))).andExpect(status().isOk());
        cisterna = UUID.randomUUID();
        cisternaDa(admin(tenantA), cisterna, 1000).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private JwtRequestPostProcessor operaio() {
        return JwtDiTest.person(tenantA, "u-op", "Mario Rossi", "op@example.com", "attrezzature-gasolio:view",
                "attrezzature-gasolio:edit");
    }

    private JwtRequestPostProcessor amministrativo() {
        return JwtDiTest.person(tenantA, "u-amm", "Anna Conti", "amm@example.com", "attrezzature-gasolio:view",
                "fuel:price");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private UUID attrezzatura(String json) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/equipment/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(json)).andExpect(status().isOk());
        return id;
    }

    private ResultActions cisternaDa(JwtRequestPostProcessor chi, UUID id, int capacita) throws Exception {
        return mvc.perform(put("/api/fuel-tanks/" + id).with(chi).contentType(MediaType.APPLICATION_JSON).content("""
                {"siteId":"%s","name":"Cisterna 1","capacityLiters":%d}
                """.formatted(sito, capacita)));
    }

    private ResultActions carico(JwtRequestPostProcessor chi, UUID id, String litri, String prezzo) throws Exception {
        return mvc.perform(put("/api/fuel-movements/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"tankId":"%s","kind":"load","movementDate":"2026-12-10","liters":%s,"unitPrice":%s,
                         "supplier":"Petroli Srl"}
                        """.formatted(cisterna, litri, prezzo)));
    }

    private ResultActions rifornimento(JwtRequestPostProcessor chi, UUID id, UUID mezzo, String litri)
            throws Exception {
        return mvc.perform(put("/api/fuel-movements/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"tankId":"%s","kind":"refuel","movementDate":"2026-12-11","liters":%s,"equipmentId":"%s",
                         "hourMeter":1200}
                        """.formatted(cisterna, litri, mezzo)));
    }

    private ResultActions movimenti(JwtRequestPostProcessor chi) throws Exception {
        return mvc.perform(get("/api/fuel-movements?siteId=" + sito).with(chi));
    }

    @Test
    void stockStaysBetweenZeroAndCapacity() throws Exception {
        UUID carico = UUID.randomUUID();
        carico(admin(tenantA), carico, "800", "1.5").andExpect(status().isOk());
        carico(admin(tenantA), carico, "800", "1.5").andExpect(status().isOk());
        carico(admin(tenantA), UUID.randomUUID(), "300", "1.5").andExpect(status().isConflict());
        rifornimento(admin(tenantA), UUID.randomUUID(), escavatore, "900").andExpect(status().isConflict());
        rifornimento(admin(tenantA), UUID.randomUUID(), escavatore, "300").andExpect(status().isOk());
        mvc.perform(get("/api/fuel-tanks?siteId=" + sito).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].stockLiters").value(500.0));
        // Il carico non scende sotto il gasolio già dato al mezzo e non si cancella; la capacità non scende sotto la
        // giacenza; la cisterna con movimenti non si toglie.
        carico(admin(tenantA), carico, "200", "1.5").andExpect(status().isConflict());
        mvc.perform(delete("/api/fuel-movements/" + carico).with(admin(tenantA))).andExpect(status().isConflict());
        cisternaDa(admin(tenantA), cisterna, 400).andExpect(status().isConflict());
        mvc.perform(delete("/api/fuel-tanks/" + cisterna).with(admin(tenantA))).andExpect(status().isConflict());
    }

    @Test
    void removingOrReducingARefuelCannotOverfillTheTank() throws Exception {
        carico(admin(tenantA), UUID.randomUUID(), "1000", "1.5").andExpect(status().isOk());
        UUID rifornimento = UUID.randomUUID();
        rifornimento(admin(tenantA), rifornimento, escavatore, "400").andExpect(status().isOk());
        carico(admin(tenantA), UUID.randomUUID(), "400", "1.5").andExpect(status().isOk());
        // La cisterna è piena: togliere o ridurre il rifornimento la farebbe traboccare.
        rifornimento(admin(tenantA), rifornimento, escavatore, "10").andExpect(status().isConflict());
        mvc.perform(delete("/api/fuel-movements/" + rifornimento).with(admin(tenantA)))
                .andExpect(status().isConflict());
    }

    @Test
    void onlyMachinesWithACardOnTheSiteAreRefuelled() throws Exception {
        carico(admin(tenantA), UUID.randomUUID(), "500", "null").andExpect(status().isOk());
        UUID nonCaricato = attrezzatura("""
                {"name":"Rullo","origin":"owned","detailed":true,"quantity":1}
                """);
        rifornimento(admin(tenantA), UUID.randomUUID(), nonCaricato, "50").andExpect(status().isUnprocessableEntity());
        UUID puntelli = attrezzatura("""
                {"name":"Puntelli","origin":"owned","quantity":40}
                """);
        rifornimento(admin(tenantA), UUID.randomUUID(), puntelli, "50").andExpect(status().isUnprocessableEntity());
    }

    @Test
    void theWorkerRecordsLitresOnlyPriceHoldersEnterThePrice() throws Exception {
        UUID id = UUID.randomUUID();
        // L'operaio registra il carico: il prezzo che manda non viene salvato e non lo vede.
        carico(operaio(), id, "500", "1.7").andExpect(status().isOk()).andExpect(jsonPath("$.unitPrice").isEmpty());
        rifornimento(operaio(), UUID.randomUUID(), escavatore, "100").andExpect(status().isOk());
        movimenti(operaio()).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].supplier").isEmpty());
        mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito).with(admin(tenantA)))
                .andExpect(jsonPath("$.warnings[0]").value("1 carico di gasolio senza prezzo"));
        cisternaDa(operaio(), UUID.randomUUID(), 500).andExpect(status().isForbidden());
        // L'amministrativo inserisce il prezzo, ma non registra litri né cisterne.
        carico(amministrativo(), id, "999", "1.62").andExpect(status().isOk())
                .andExpect(jsonPath("$.unitPrice").value(1.62))
                .andExpect(jsonPath("$.liters").value(500.0));
        carico(amministrativo(), UUID.randomUUID(), "100", "1.62").andExpect(status().isForbidden());
        cisternaDa(amministrativo(), UUID.randomUUID(), 500).andExpect(status().isForbidden());
        mvc.perform(delete("/api/fuel-movements/" + id).with(amministrativo())).andExpect(status().isForbidden());
        // Con il prezzo, l'operaio non cambia più i litri del carico né lo cancella: farebbe cambiare il costo.
        carico(operaio(), id, "450", "null").andExpect(status().isForbidden());
        mvc.perform(delete("/api/fuel-movements/" + id).with(operaio())).andExpect(status().isForbidden());
        // Costo del cantiere: 500 l × 1,62 € = 810 €.
        mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[3].total").value(810.0))
                .andExpect(jsonPath("$.categories[3].rows[0].source").value("fuel"));
    }

    @Test
    void tenantsAreIsolatedAndDeleteIsRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        carico(admin(tenantA), id, "500", "1.5").andExpect(status().isOk());
        mvc.perform(get("/api/fuel-movements?siteId=" + sito).with(admin(tenantB))).andExpect(status().isNotFound());
        mvc.perform(get("/api/fuel-tanks?siteId=" + sito).with(admin(tenantB))).andExpect(status().isNotFound());
        carico(admin(tenantB), id, "100", "1.5").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/fuel-movements/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/fuel-tanks/" + cisterna).with(admin(tenantB))).andExpect(status().isNoContent());
        movimenti(admin(tenantA)).andExpect(jsonPath("$.length()").value(1));

        mvc.perform(delete("/api/fuel-movements/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/fuel-movements/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        movimenti(admin(tenantA)).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete("/api/fuel-tanks/" + cisterna).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/fuel-tanks/" + cisterna).with(admin(tenantA))).andExpect(status().isNoContent());
    }
}
