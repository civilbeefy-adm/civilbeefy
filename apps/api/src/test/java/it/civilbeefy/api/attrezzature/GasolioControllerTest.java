package it.civilbeefy.api.attrezzature;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.jayway.jsonpath.JsonPath;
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
 * prezzo solo a chi ha {@code fuel:price}, carichi con il prezzo corretti solo da Amministrativo, Manager e
 * Capocantiere ({@code fuel:correct}), notifica ai capocantiere quando la cisterna scende sotto il 20%, isolamento tra
 * aziende, cancellazione ripetibile, costo nei costi industriali (litri × prezzo dei carichi).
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
            for (String utente : new String[] { "u-admin", "u-op", "u-amm", "u-cc" }) {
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

    /** Capocantiere: tiene il registro e corregge i carichi con il prezzo, ma non lo inserisce. */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Carla Bianchi", "cc@example.com", "attrezzature-gasolio:view",
                "attrezzature-gasolio:edit", "fuel:correct");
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

    private ResultActions travaso(JwtRequestPostProcessor chi, UUID id, UUID da, UUID a, String litri)
            throws Exception {
        return mvc.perform(put("/api/fuel-movements/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"tankId":"%s","kind":"transfer","movementDate":"2026-12-12","liters":%s,"targetTankId":%s}
                        """.formatted(da, litri, a == null ? "null" : '"' + a.toString() + '"')));
    }

    private double giacenza(UUID tankId) throws Exception {
        String json = mvc.perform(get("/api/fuel-tanks?siteId=" + sito).with(admin(tenantA)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<Double> litri = JsonPath.read(json, "$[?(@.id == '" + tankId + "')].stockLiters");
        return litri.get(0);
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
        // L'amministrativo inserisce il prezzo, ma non registra carichi nuovi né cisterne.
        carico(amministrativo(), id, "500", "1.62").andExpect(status().isOk())
                .andExpect(jsonPath("$.unitPrice").value(1.62))
                .andExpect(jsonPath("$.liters").value(500.0));
        carico(amministrativo(), UUID.randomUUID(), "100", "1.62").andExpect(status().isForbidden());
        cisternaDa(amministrativo(), UUID.randomUUID(), 500).andExpect(status().isForbidden());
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

    @Test
    void pricedLoadsAreCorrectedByAdministrationManagerAndSiteManagerOnly() throws Exception {
        // Risposta 4 di Alex del 15/12/2026: Amministrativo, Manager e Capocantiere; Caposquadra e Operaio no.
        UUID id = UUID.randomUUID();
        carico(admin(tenantA), id, "500", "1.5").andExpect(status().isOk());
        UUID rifornimento = UUID.randomUUID();
        rifornimento(operaio(), rifornimento, escavatore, "100").andExpect(status().isOk());

        carico(operaio(), id, "450", "null").andExpect(status().isForbidden());
        mvc.perform(delete("/api/fuel-movements/" + id).with(operaio())).andExpect(status().isForbidden());

        // Il capocantiere corregge litri e data, ma il prezzo che manda non viene salvato.
        carico(capocantiere(tenantA), id, "450", "9.99").andExpect(status().isOk());
        movimenti(admin(tenantA)).andExpect(jsonPath("$[0].liters").value(450.0))
                .andExpect(jsonPath("$[0].unitPrice").value(1.5));
        // L'amministrativo corregge i litri di un carico (la giacenza resta tra zero e la capacità), non i rifornimenti.
        carico(amministrativo(), id, "1200", "1.5").andExpect(status().isConflict());
        carico(amministrativo(), id, "400", "1.5").andExpect(status().isOk())
                .andExpect(jsonPath("$.liters").value(400.0));
        mvc.perform(delete("/api/fuel-movements/" + rifornimento).with(amministrativo()))
                .andExpect(status().isForbidden());

        // Un capocantiere di un'altra azienda non lo vede né lo tocca.
        carico(capocantiere(tenantB), id, "300", "null").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/fuel-movements/" + id).with(capocantiere(tenantB)))
                .andExpect(status().isNoContent());
        movimenti(admin(tenantA)).andExpect(jsonPath("$.length()").value(2));

        // Cancellazione: prima il rifornimento (il gasolio era già dato al mezzo), poi il carico con il prezzo.
        mvc.perform(delete("/api/fuel-movements/" + rifornimento).with(capocantiere(tenantA)))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/fuel-movements/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        movimenti(admin(tenantA)).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void theSiteManagerIsNotifiedOnceWhenTheTankDropsBelowTwentyPercent() throws Exception {
        // Risposta 5 di Alex del 15/12/2026: notifica ai capocantiere del cantiere, non agli altri ruoli.
        for (String[] p : new String[][] { { "u-cc", "capocantiere" }, { "u-cs", "caposquadra" } }) {
            ContestoTenant.runAs(tenantA, () -> {
                jdbc.update("INSERT INTO app_users (tenant_id, user_id, name) VALUES (?, ?, ?)", tenantA, p[0], p[0]);
                jdbc.update("INSERT INTO workers (id, tenant_id, first_name, last_name, user_id, site_id) "
                        + "VALUES (?, ?, 'Nome', 'Cognome', ?, ?)", UUID.randomUUID(), tenantA, p[0], sito);
                jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                        p[0], tenantA, p[1]);
            });
        }
        carico(admin(tenantA), UUID.randomUUID(), "500", "1.5").andExpect(status().isOk());
        rifornimento(operaio(), UUID.randomUUID(), escavatore, "250").andExpect(status().isOk());
        assertThat(avvisi("u-cc")).isZero();
        // 1000 l di capacità: a 150 l la cisterna è sotto i 200 l del 20%.
        rifornimento(operaio(), UUID.randomUUID(), escavatore, "100").andExpect(status().isOk());
        assertThat(avvisi("u-cc")).isEqualTo(1);
        // Finché resta sotto, nessun'altra notifica.
        UUID ultimo = UUID.randomUUID();
        rifornimento(operaio(), ultimo, escavatore, "50").andExpect(status().isOk());
        assertThat(avvisi("u-cc")).isEqualTo(1);
        // Risale sopra il 20% e scende di nuovo: seconda notifica.
        carico(admin(tenantA), UUID.randomUUID(), "500", "1.5").andExpect(status().isOk());
        rifornimento(operaio(), UUID.randomUUID(), escavatore, "450").andExpect(status().isOk());
        assertThat(avvisi("u-cc")).isEqualTo(2);
        assertThat(avvisi("u-cs")).isZero();
        assertThat(avvisi("u-op")).isZero();
    }

    /** Voce 1.16i: 500 litri da A (2.000) a B (1.000, capacità 5.000) lasciano 1.500 e 1.500. */
    @Test
    void transferMovesLitresBetweenTanksWithinStockAndCapacity() throws Exception {
        UUID grande = UUID.randomUUID();
        cisternaDa(admin(tenantA), grande, 5000).andExpect(status().isOk());
        UUID piccola = UUID.randomUUID();
        cisternaDa(admin(tenantA), piccola, 2000).andExpect(status().isOk());
        mvc.perform(put("/api/fuel-movements/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"tankId":"%s","kind":"load","movementDate":"2026-12-10","liters":2000}
                        """.formatted(piccola))).andExpect(status().isOk());
        mvc.perform(put("/api/fuel-movements/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"tankId":"%s","kind":"load","movementDate":"2026-12-10","liters":1000}
                        """.formatted(grande))).andExpect(status().isOk());

        UUID t = UUID.randomUUID();
        travaso(operaio(), t, piccola, grande, "500").andExpect(status().isOk())
                .andExpect(jsonPath("$.targetTankId").value(grande.toString()));
        travaso(operaio(), t, piccola, grande, "500").andExpect(status().isOk());
        assertThat(giacenza(piccola)).isEqualTo(1500.0);
        assertThat(giacenza(grande)).isEqualTo(1500.0);

        // Oltre la giacenza della partenza, oltre la capacità dell'arrivo, nella stessa cisterna, senza arrivo: rifiutati.
        travaso(operaio(), UUID.randomUUID(), piccola, grande, "1600").andExpect(status().isConflict());
        travaso(operaio(), UUID.randomUUID(), grande, piccola, "600").andExpect(status().isConflict());
        travaso(operaio(), UUID.randomUUID(), piccola, piccola, "10").andExpect(status().isUnprocessableEntity());
        travaso(operaio(), UUID.randomUUID(), piccola, null, "10").andExpect(status().isUnprocessableEntity());
        // L'arrivo non si cambia; l'Amministrativo (solo prezzi) non registra travasi.
        travaso(operaio(), t, piccola, cisterna, "500").andExpect(status().isUnprocessableEntity());
        travaso(amministrativo(), UUID.randomUUID(), piccola, grande, "10").andExpect(status().isForbidden());
        // Una cisterna di un altro cantiere non riceve travasi.
        UUID altrove = UUID.randomUUID();
        UUID altroSito = cantiere(tenantA);
        mvc.perform(put("/api/fuel-tanks/" + altrove).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Altrove","capacityLiters":1000}
                        """.formatted(altroSito))).andExpect(status().isOk());
        travaso(operaio(), UUID.randomUUID(), piccola, altrove, "10").andExpect(status().isUnprocessableEntity());

        // La cisterna di arrivo non si toglie; il gasolio travasato e già usato non torna indietro.
        mvc.perform(delete("/api/fuel-tanks/" + grande).with(admin(tenantA))).andExpect(status().isConflict());
        travaso(operaio(), UUID.randomUUID(), grande, cisterna, "1000").andExpect(status().isOk());
        travaso(operaio(), UUID.randomUUID(), grande, piccola, "400").andExpect(status().isOk());
        mvc.perform(delete("/api/fuel-movements/" + t).with(operaio())).andExpect(status().isConflict());
        assertThat(giacenza(grande)).isEqualTo(100.0);
        movimenti(admin(tenantA)).andExpect(jsonPath("$[?(@.kind == 'transfer')]", hasSize(3)));
    }

    private int avvisi(String utente) {
        return ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id "
                        + "WHERE r.user_id = ? AND n.type = 'fuel.tank.low'", Integer.class, utente));
    }
}
