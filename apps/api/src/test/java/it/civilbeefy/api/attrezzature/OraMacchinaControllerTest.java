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
 * Ore delle macchine (voce 1.16c): una riga per mezzo e giorno tra rapportino e registro, solo mezzi con scheda sul
 * cantiere, isolamento tra aziende, cancellazione ripetibile, costo nei costi industriali solo per i mezzi di proprietà.
 * Voce 1.16g: le ore del caposquadra contano solo dopo la conferma del capocantiere.
 */
@AutoConfigureMockMvc
class OraMacchinaControllerTest extends TestIntegrazioneBase {

    private static final String GIORNO = "2026-12-10";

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

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cs", "u-op" }) {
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
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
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

    private ResultActions ore(JwtRequestPostProcessor chi, UUID id, UUID mezzo, String ore, String fonte)
            throws Exception {
        return mvc.perform(put("/api/equipment-hours/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","workDate":"%s","hours":%s,"source":"%s"}
                        """.formatted(mezzo, sito, GIORNO, ore, fonte)));
    }

    private ResultActions elenco(JwtRequestPostProcessor chi) throws Exception {
        return mvc.perform(get("/api/equipment-hours?siteId=" + sito + "&from=2026-12-07&to=2026-12-13").with(chi));
    }

    @Test
    void reportAndRegisterShareOneRowPerMachineAndDay() throws Exception {
        UUID registro = UUID.randomUUID();
        ore(admin(tenantA), registro, escavatore, "8", "register").andExpect(status().isOk());
        ore(admin(tenantA), registro, escavatore, "8", "register").andExpect(status().isOk());
        // Dal rapportino, con un altro id (altro dispositivo): aggiorna la stessa riga, vale l'ultimo invio.
        ore(admin(tenantA), UUID.randomUUID(), escavatore, "6.5", "report")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(registro.toString()));
        elenco(admin(tenantA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].hours").value(6.5))
                .andExpect(jsonPath("$[0].source").value("report"));
    }

    @Test
    void tenantsAreIsolatedAndDeleteIsRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        ore(admin(tenantA), id, escavatore, "8", "register").andExpect(status().isOk());
        elenco(admin(tenantB)).andExpect(status().isNotFound());
        ore(admin(tenantB), id, escavatore, "4", "register").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/equipment-hours/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        elenco(admin(tenantA)).andExpect(jsonPath("$.length()").value(1));

        mvc.perform(delete("/api/equipment-hours/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/equipment-hours/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        elenco(admin(tenantA)).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void onlyMachinesWithACardOnTheSiteHaveHours() throws Exception {
        UUID puntelli = attrezzatura("""
                {"name":"Puntelli 3 m","origin":"owned","quantity":40,"hourlyCost":0.2}
                """);
        ore(admin(tenantA), UUID.randomUUID(), puntelli, "8", "register").andExpect(status().isUnprocessableEntity());
        UUID nonCaricato = attrezzatura("""
                {"name":"Rullo","origin":"owned","detailed":true,"quantity":1,"hourlyCost":30}
                """);
        ore(admin(tenantA), UUID.randomUUID(), nonCaricato, "8", "register")
                .andExpect(status().isUnprocessableEntity());
        ore(admin(tenantA), UUID.randomUUID(), escavatore, "25", "register").andExpect(status().isBadRequest());
    }

    @Test
    void theForemanWritesHoursTheWorkerOnlyReadsThem() throws Exception {
        JwtRequestPostProcessor caposquadra = JwtDiTest.person(tenantA, "u-cs", "Ciro Squadra", "cs@example.com",
                "attrezzature-ore:view", "attrezzature-ore:edit");
        JwtRequestPostProcessor operaio = JwtDiTest.person(tenantA, "u-op", "Mario Rossi", "op@example.com",
                "attrezzature-ore:view");
        ore(caposquadra, UUID.randomUUID(), escavatore, "7", "register").andExpect(status().isOk());
        ore(operaio, UUID.randomUUID(), escavatore, "7", "register").andExpect(status().isForbidden());
        elenco(operaio).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
    }

    private ResultActions costiMezzi() throws Exception {
        return mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[3].category").value("equipment"));
    }

    @Test
    void theForemansHoursCountOnlyAfterTheSiteManagerConfirmsThem() throws Exception {
        JwtRequestPostProcessor caposquadra = JwtDiTest.person(tenantA, "u-cs", "Ciro Squadra", "cs@example.com",
                "attrezzature-ore:view", "attrezzature-ore:edit");
        JwtRequestPostProcessor capocantiere = JwtDiTest.person(tenantA, "u-admin", "Carlo Cantiere",
                "cc@example.com", "attrezzature-ore:view", "attrezzature-ore:edit", "equipment-hours:approve");
        JwtRequestPostProcessor capocantiereB = JwtDiTest.person(tenantB, "u-admin", "Bruno Altro",
                "b@example.com", "equipment-hours:approve");
        UUID id = UUID.randomUUID();
        // Il caposquadra (offline, poi la outbox) scrive 6 ore: proposta in attesa, nessun costo.
        ore(caposquadra, id, escavatore, "6", "register").andExpect(status().isOk())
                .andExpect(jsonPath("$.pending").value(true))
                .andExpect(jsonPath("$.approvedHours").doesNotExist());
        costiMezzi().andExpect(jsonPath("$.categories[3].total").value(0.0));
        mvc.perform(get("/api/equipment-hours/to-approve/count").with(capocantiere))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1));
        mvc.perform(get("/api/equipment-hours/to-approve/count").with(capocantiereB))
                .andExpect(jsonPath("$.count").value(0));
        mvc.perform(get("/api/equipment-hours/to-approve/count").with(caposquadra))
                .andExpect(status().isForbidden());

        // Il capocantiere conferma: entrano nei costi (6 h × 45 €) e il numero rosso si azzera.
        ore(capocantiere, UUID.randomUUID(), escavatore, "6", "register").andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.pending").value(false))
                .andExpect(jsonPath("$.approvedHours").value(6.0));
        costiMezzi().andExpect(jsonPath("$.categories[3].total").value(270.0));
        mvc.perform(get("/api/equipment-hours/to-approve/count").with(capocantiere))
                .andExpect(jsonPath("$.count").value(0));

        // Una nuova proposta del caposquadra non toglie dai costi le ore confermate, e lui non le cancella.
        ore(caposquadra, id, escavatore, "8", "register").andExpect(status().isOk())
                .andExpect(jsonPath("$.hours").value(8.0))
                .andExpect(jsonPath("$.approvedHours").value(6.0))
                .andExpect(jsonPath("$.pending").value(true));
        costiMezzi().andExpect(jsonPath("$.categories[3].total").value(270.0));
        mvc.perform(delete("/api/equipment-hours/" + id).with(caposquadra)).andExpect(status().isForbidden());

        // Il capocantiere corregge a 7: vale 7.
        ore(capocantiere, id, escavatore, "7", "register").andExpect(jsonPath("$.pending").value(false));
        costiMezzi().andExpect(jsonPath("$.categories[3].total").value(315.0));
        mvc.perform(delete("/api/equipment-hours/" + id).with(capocantiere)).andExpect(status().isNoContent());
    }

    @Test
    void theForemanWithdrawsAProposalNeverConfirmed() throws Exception {
        JwtRequestPostProcessor caposquadra = JwtDiTest.person(tenantA, "u-cs", "Ciro Squadra", "cs@example.com",
                "attrezzature-ore:view", "attrezzature-ore:edit");
        UUID id = UUID.randomUUID();
        ore(caposquadra, id, escavatore, "6", "register").andExpect(status().isOk());
        mvc.perform(delete("/api/equipment-hours/" + id).with(caposquadra)).andExpect(status().isNoContent());
        elenco(caposquadra).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void reportsNotClosedAreCountedForWhoManagesThem() throws Exception {
        JwtRequestPostProcessor capocantiere = JwtDiTest.person(tenantA, "u-admin", "Carlo Cantiere",
                "cc@example.com", "attrezzature-segnalazioni:view", "attrezzature-segnalazioni:edit");
        JwtRequestPostProcessor operaio = JwtDiTest.person(tenantA, "u-op", "Mario Rossi", "op@example.com",
                "attrezzature-segnalazioni:view");
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/equipment-reports/" + id).with(operaio).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","kind":"fault","description":"Perde olio"}
                        """.formatted(escavatore, sito))).andExpect(status().isOk());
        mvc.perform(get("/api/equipment-reports/open/count").with(capocantiere))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1));
        mvc.perform(get("/api/equipment-reports/open/count").with(operaio)).andExpect(status().isForbidden());
        mvc.perform(get("/api/equipment-reports/open/count")
                .with(JwtDiTest.person(tenantB, "u-admin", "Bruno", "b@example.com", "attrezzature-segnalazioni:edit")))
                .andExpect(jsonPath("$.count").value(0));
        mvc.perform(put("/api/equipment-reports/" + id).with(capocantiere).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","kind":"fault","description":"Perde olio","status":"taken"}
                        """.formatted(escavatore, sito))).andExpect(status().isOk());
        mvc.perform(get("/api/equipment-reports/open/count").with(capocantiere))
                .andExpect(jsonPath("$.count").value(1));
        mvc.perform(put("/api/equipment-reports/" + id).with(capocantiere).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"equipmentId":"%s","siteId":"%s","kind":"fault","description":"Perde olio","status":"closed",
                         "outcome":"Sostituito il tubo","conditionAfter":"ok"}
                        """.formatted(escavatore, sito))).andExpect(status().isOk());
        mvc.perform(get("/api/equipment-reports/open/count").with(capocantiere))
                .andExpect(jsonPath("$.count").value(0));
    }

    @Test
    void onlyOwnedMachinesCostHoursTimesHourlyCost() throws Exception {
        UUID nolo = attrezzatura("""
                {"name":"Gru a noleggio","origin":"rented","detailed":true,"quantity":1,"siteId":"%s",
                 "rentalFrom":"2026-12-09","returnedOn":"2026-12-10","rentalRate":100,"rentalRateUnit":"day"}
                """.formatted(sito));
        ore(admin(tenantA), UUID.randomUUID(), escavatore, "10", "register").andExpect(status().isOk());
        ore(admin(tenantA), UUID.randomUUID(), nolo, "8", "report").andExpect(status().isOk());
        // Escavatore 10 h × 45 € = 450; gru a canone, 2 giorni × 100 € = 200; le ore della gru non costano.
        mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[3].category").value("equipment"))
                .andExpect(jsonPath("$.categories[3].total").value(650.0))
                .andExpect(jsonPath("$.categories[3].rows.length()").value(2));
    }

    @Test
    void aMachineWorksOnOneSitePerDayAndPastHoursStayEditableAfterItLeaves() throws Exception {
        UUID altroSito = cantiere(tenantA);
        UUID id = UUID.randomUUID();
        ore(admin(tenantA), id, escavatore, "8", "register").andExpect(status().isOk());
        // Lo scarico e lo carico su un altro cantiere: le ore del 10/12 restano sul primo e si correggono ancora.
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE equipment_assignments SET site_id = ? WHERE equipment_id = ?", altroSito, escavatore));
        ore(admin(tenantA), id, escavatore, "7", "register").andExpect(status().isOk());
        ore(admin(tenantA), UUID.randomUUID(), escavatore, "7", "report").andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()));
        mvc.perform(put("/api/equipment-hours/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"equipmentId":"%s","siteId":"%s","workDate":"%s","hours":5}
                        """.formatted(escavatore, altroSito, GIORNO))).andExpect(status().isConflict());
        // Ore nuove su un giorno senza ore: il mezzo non è più su questo cantiere.
        mvc.perform(put("/api/equipment-hours/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"equipmentId":"%s","siteId":"%s","workDate":"2026-12-11","hours":5}
                        """.formatted(escavatore, sito))).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void noNewHoursAfterTheRentalIsReturned() throws Exception {
        UUID nolo = attrezzatura("""
                {"name":"Gru a noleggio","origin":"rented","detailed":true,"quantity":1,"siteId":"%s",
                 "rentalFrom":"2026-12-01","returnedOn":"2026-12-09","rentalRate":100,"rentalRateUnit":"day"}
                """.formatted(sito));
        ore(admin(tenantA), UUID.randomUUID(), nolo, "8", "report").andExpect(status().isUnprocessableEntity());
    }
}
