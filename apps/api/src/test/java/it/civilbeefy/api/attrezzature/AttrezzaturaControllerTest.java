package it.civilbeefy.api.attrezzature;

import static org.assertj.core.api.Assertions.assertThat;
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
 * Attrezzature (voci 1.16a-b): parco, carico sui cantieri con le quantità, noleggi, costi per ruolo, segnalazioni con
 * stato del mezzo e notifiche, isolamento tra aziende, idempotenza.
 */
@AutoConfigureMockMvc
class AttrezzaturaControllerTest extends TestIntegrazioneBase {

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
    UUID altroSito;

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
        sito = cantiere(tenantA);
        altroSito = cantiere(tenantA);
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    /** Capocantiere: consulta il parco, carica sui cantieri, noleggi e segnalazioni (non modifica il parco). */
    private JwtRequestPostProcessor capocantiere() {
        return JwtDiTest.person(tenantA, "u-cc", "Carla Capo", "cc@example.com", "attrezzature-parco:view",
                "attrezzature-inventario:view", "attrezzature-inventario:edit", "attrezzature-noleggi:view",
                "attrezzature-noleggi:edit", "attrezzature-segnalazioni:view", "attrezzature-segnalazioni:edit",
                "attachments:read", "attachments:write");
    }

    private JwtRequestPostProcessor operaio(String sub) {
        return JwtDiTest.person(tenantA, sub, "Mario Rossi", "o@example.com", "attrezzature-segnalazioni:view",
                "attachments:read", "attachments:write");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private ResultActions salva(UUID tenant, UUID id, String json) throws Exception {
        return mvc.perform(put("/api/equipment/" + id).with(admin(tenant))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String puntelli(int quantita) {
        return """
                {"name":"Puntelli 3 m","category":"Casseri","origin":"owned","quantity":%d,"hourlyCost":0.20}
                """.formatted(quantita);
    }

    private static String escavatore() {
        return """
                {"name":"Escavatore 14 t","category":"Movimento terra","origin":"owned","detailed":true,"quantity":1,
                 "serial":"AB123CD","hourlyCost":45,"inspectionDue":"2027-03-01"}
                """;
    }

    private ResultActions carica(JwtRequestPostProcessor chi, UUID id, UUID attrezzatura, UUID cantiere, int q)
            throws Exception {
        return mvc.perform(put("/api/equipment-assignments/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","quantity":%d}
                        """.formatted(attrezzatura, cantiere, q)));
    }

    private ResultActions segnala(JwtRequestPostProcessor chi, UUID id, UUID mezzo, String extra) throws Exception {
        return mvc.perform(put("/api/equipment-reports/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","kind":"fault","description":"Perde olio idraulico"%s}
                        """.formatted(mezzo, sito, extra)));
    }

    @Test
    void upsertIsIdempotentAndTenantsAreIsolated() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, escavatore()).andExpect(status().isOk());
        salva(tenantA, id, escavatore()).andExpect(status().isOk()).andExpect(jsonPath("$.serial").value("AB123CD"));

        mvc.perform(get("/api/equipment").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].hourlyCost").value(45));
        mvc.perform(get("/api/equipment").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete("/api/equipment/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/equipment").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void deleteIsLogicalRepeatableAndReleasesTheSites() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, puntelli(40)).andExpect(status().isOk());
        carica(capocantiere(), UUID.randomUUID(), id, sito, 25).andExpect(status().isOk());
        mvc.perform(delete("/api/equipment/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/equipment/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/equipment").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
        assertThat(ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM equipment_assignments WHERE equipment_id = ? AND deleted_at IS NULL",
                Integer.class, id))).isZero();
    }

    @Test
    void quantitiesAreSplitBetweenSitesWithoutExceedingTheTotal() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, puntelli(40)).andExpect(status().isOk());
        UUID qui = UUID.randomUUID();
        carica(capocantiere(), qui, id, sito, 25).andExpect(status().isOk());
        carica(capocantiere(), UUID.randomUUID(), id, altroSito, 15).andExpect(status().isOk());
        carica(capocantiere(), UUID.randomUUID(), id, altroSito, 16).andExpect(status().isConflict());
        // Un secondo dispositivo con un altro id sullo stesso cantiere scrive la stessa riga.
        carica(capocantiere(), UUID.randomUUID(), id, sito, 20).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(qui.toString()));
        mvc.perform(get("/api/equipment").with(capocantiere()))
                .andExpect(jsonPath("$[0].assignments.length()").value(2));
        // Non si riduce il totale sotto quanto è sui cantieri; si rilascia con quantità 0.
        salva(tenantA, id, puntelli(30)).andExpect(status().isConflict());
        carica(capocantiere(), qui, id, sito, 0).andExpect(status().isOk()).andExpect(jsonPath("$.quantity").value(0));
        salva(tenantA, id, puntelli(30)).andExpect(status().isOk());

        UUID mezzo = UUID.randomUUID();
        salva(tenantA, mezzo, escavatore()).andExpect(status().isOk());
        carica(capocantiere(), UUID.randomUUID(), mezzo, sito, 1).andExpect(status().isOk());
        // Voce 1.16m: vale il primo arrivato; il secondo riceve un 409 «già impegnato» che il client tiene da rivedere.
        carica(capocantiere(), UUID.randomUUID(), mezzo, altroSito, 1).andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:civil-beefy:gia-impegnato"))
                .andExpect(jsonPath("$.detail").value("«Escavatore 14 t» è già tutta su altri cantieri"));
    }

    @Test
    void siteMustBelongToTheSameCompany() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, puntelli(10)).andExpect(status().isOk());
        UUID altrui = cantiere(tenantB);
        carica(capocantiere(), UUID.randomUUID(), id, altrui, 1).andExpect(status().isUnprocessableEntity());
        salva(tenantA, UUID.randomUUID(), """
                {"name":"Gru","origin":"rented","quantity":1,"siteId":"%s"}
                """.formatted(altrui)).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void onlyWhoHasTheFleetEditsItButTheSiteManagerRegistersRentals() throws Exception {
        mvc.perform(put("/api/equipment/" + UUID.randomUUID()).with(capocantiere())
                .contentType(MediaType.APPLICATION_JSON).content(puntelli(5))).andExpect(status().isForbidden());
        mvc.perform(put("/api/equipment/" + UUID.randomUUID()).with(capocantiere())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"name":"Piattaforma aerea","origin":"rented","quantity":1,"siteId":"%s","supplier":"Noli Srl",
                         "rentalFrom":"2026-12-01","rentalTo":"2026-12-20","rentalRate":120,"rentalRateUnit":"day"}
                        """.formatted(sito)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rentalRate").value(120))
                .andExpect(jsonPath("$.costsVisible").value(true));
        mvc.perform(put("/api/equipment/" + UUID.randomUUID()).with(capocantiere())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"name":"Gru","origin":"rented","quantity":1,"siteId":"%s",
                         "rentalFrom":"2026-12-10","rentalTo":"2026-12-01"}
                        """.formatted(sito))).andExpect(status().isBadRequest());
    }

    @Test
    void workersSeeTheEquipmentWithoutCostsAndCannotWriteIt() throws Exception {
        salva(tenantA, UUID.randomUUID(), escavatore()).andExpect(status().isOk());
        mvc.perform(get("/api/equipment").with(operaio("u-mario")))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].hourlyCost").doesNotExist())
                .andExpect(jsonPath("$[0].costsVisible").value(false));
        mvc.perform(put("/api/equipment/" + UUID.randomUUID()).with(operaio("u-mario"))
                .contentType(MediaType.APPLICATION_JSON).content(puntelli(1))).andExpect(status().isForbidden());
        carica(operaio("u-mario"), UUID.randomUUID(), UUID.randomUUID(), sito, 1).andExpect(status().isForbidden());
    }

    @Test
    void aFaultReportBreaksTheMachineNotifiesTheSiteAndIsClosedWithTheOutcome() throws Exception {
        UUID mezzo = UUID.randomUUID();
        salva(tenantA, mezzo, escavatore()).andExpect(status().isOk());
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("INSERT INTO app_users (tenant_id, user_id, name) VALUES (?, 'u-resp', 'Responsabile'), "
                    + "(?, 'u-mario', 'Mario Rossi')", tenantA, tenantA);
            jdbc.update("UPDATE sites SET manager_id = 'u-resp' WHERE id = ?", sito);
        });

        UUID id = UUID.randomUUID();
        segnala(operaio("u-mario"), id, mezzo, "").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("open")).andExpect(jsonPath("$.reportedByName").value("Mario Rossi"));
        segnala(operaio("u-mario"), id, mezzo, "").andExpect(status().isOk());
        mvc.perform(get("/api/equipment").with(capocantiere())).andExpect(jsonPath("$[0].condition").value("fault"));
        assertThat(ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id "
                        + "WHERE r.user_id = 'u-resp' AND n.type = 'equipment.report'", Integer.class))).isEqualTo(1);

        // L'operaio non chiude; un altro operaio non la vede né la modifica.
        segnala(operaio("u-mario"), id, mezzo, ",\"status\":\"closed\"").andExpect(status().isConflict());
        mvc.perform(get("/api/equipment-reports").with(operaio("u-luca"))).andExpect(jsonPath("$.length()").value(0));
        segnala(operaio("u-luca"), id, mezzo, "").andExpect(status().isNotFound());

        segnala(capocantiere(), id, mezzo, ",\"status\":\"taken\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.takenBy").value("u-cc"));
        segnala(capocantiere(), id, mezzo,
                ",\"status\":\"closed\",\"outcome\":\"Sostituito il tubo\",\"cost\":180,\"conditionAfter\":\"ok\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.closedBy").value("u-cc"))
                .andExpect(jsonPath("$.cost").value(180));
        mvc.perform(get("/api/equipment").with(capocantiere())).andExpect(jsonPath("$[0].condition").value("ok"));
        mvc.perform(get("/api/equipment-reports").with(operaio("u-mario")))
                .andExpect(jsonPath("$[0].status").value("closed")).andExpect(jsonPath("$[0].cost").doesNotExist());
        assertThat(ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id "
                        + "WHERE r.user_id = 'u-mario' AND n.type = 'equipment.report.closed'", Integer.class)))
                .isEqualTo(1);

        mvc.perform(delete("/api/equipment-reports/" + id).with(capocantiere())).andExpect(status().isNoContent());
        mvc.perform(delete("/api/equipment-reports/" + id).with(capocantiere())).andExpect(status().isNoContent());
        mvc.perform(delete("/api/equipment-reports/" + id).with(operaio("u-mario"))).andExpect(status().isForbidden());
    }

    @Test
    void reportsOfAnotherCompanyAreInvisible() throws Exception {
        UUID mezzo = UUID.randomUUID();
        salva(tenantA, mezzo, escavatore()).andExpect(status().isOk());
        segnala(operaio("u-mario"), UUID.randomUUID(), mezzo, "").andExpect(status().isOk());
        mvc.perform(get("/api/equipment-reports").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(put("/api/equipment-reports/" + UUID.randomUUID()).with(admin(tenantB))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"equipmentId":"%s","kind":"fault","description":"x"}
                        """.formatted(mezzo))).andExpect(status().isUnprocessableEntity());
    }
}
