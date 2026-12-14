package it.civilbeefy.api.rapportini;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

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
 * Lista da fare (voce 1.13c): compiti del capocantiere alle squadre, giro dal Manager, «Le mie ore» dell'operaio,
 * esiti (per la squadra solo il caposquadra), notifiche, isolamento tra aziende, ambito e idempotenza.
 */
@AutoConfigureMockMvc
class CompitoControllerTest extends TestIntegrazioneBase {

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
    UUID capo;
    UUID squadra;
    UUID mario;
    UUID luca;
    UUID escavatore;
    final LocalDate oggi = LocalDate.now(ZoneId.of("Europe/Rome"));

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            assegna(t, "u-admin", "admin");
            assegna(t, "u-cc", "capocantiere");
            ContestoTenant.runAs(t, () -> jdbc.update("""
                    INSERT INTO app_users (tenant_id, user_id, name) VALUES (?, 'u-cc', 'Capocantiere'),
                        (?, 'u-capo', 'Verdi'), (?, 'u-mario', 'Rossi'), (?, 'u-man', 'Manager')
                    """, t, t, t, t));
        }
        assegna(tenantA, "u-capo", "caposquadra");
        assegna(tenantA, "u-mario", "operaio");
        sito = cantiere(tenantA, "u-man");
        altroSito = cantiere(tenantA, "u-altro");
        persona(UUID.randomUUID(), "Bassi", ",\"userId\":\"u-cc\",\"siteId\":\"" + sito + "\"");
        capo = persona(UUID.randomUUID(), "Verdi", ",\"teamLeader\":true,\"userId\":\"u-capo\",\"siteId\":\"" + sito + "\"");
        mario = persona(UUID.randomUUID(), "Rossi", ",\"userId\":\"u-mario\",\"siteId\":\"" + sito
                + "\",\"teamLeaderId\":\"" + capo + "\"");
        luca = persona(UUID.randomUUID(), "Bianchi", ",\"siteId\":\"" + sito + "\"");
        squadra = squadra(tenantA, sito, capo, "Squadra Verdi");
        inSquadra(tenantA, squadra, mario);
        escavatore = UUID.randomUUID();
        mvc.perform(put("/api/equipment/" + escavatore).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Escavatore 14 t","category":"Movimento terra","origin":"owned","quantity":1,"hourlyCost":30}
                        """)).andExpect(status().isOk());
    }

    /** Crea una squadra del cantiere (il servizio vi mette il caposquadra) e ne anticipa l'inizio di 30 giorni. */
    private UUID squadra(UUID tenant, UUID sito, UUID capo, String nome) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/squads/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content(
                "{\"siteId\":\"%s\",\"name\":\"%s\",\"leaderId\":\"%s\",\"active\":true}"
                        .formatted(sito, nome, capo))).andExpect(status().isOk());
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "UPDATE squadra_membri SET valid_from = ? WHERE squad_id = ? AND role = 'leader'",
                java.sql.Date.valueOf(LocalDate.now().minusDays(30)), id));
        return id;
    }

    /** Mette una persona in squadra da 30 giorni fa, senza fine. */
    private void inSquadra(UUID tenant, UUID squadra, UUID persona) throws Exception {
        mvc.perform(put("/api/squad-members/" + UUID.randomUUID()).with(admin(tenant))
                .contentType(MediaType.APPLICATION_JSON).content(
                "{\"squadId\":\"%s\",\"workerId\":\"%s\",\"validFrom\":\"%s\",\"validUntil\":null,\"role\":\"worker\"}"
                        .formatted(squadra, persona, LocalDate.now().minusDays(30)))).andExpect(status().isOk());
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

    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Bassi Carlo", "cc@example.com", "rapportini-lista:view",
                "rapportini-lista:edit");
    }

    private JwtRequestPostProcessor manager() {
        return JwtDiTest.person(tenantA, "u-man", "Manager", "m@example.com", "rapportini-lista:view",
                "rapportini-lista:edit");
    }

    private JwtRequestPostProcessor lavoratore(String utente) {
        return JwtDiTest.person(tenantA, utente, utente, utente + "@example.com", "maestranze-ore:view",
                "maestranze-ore:edit");
    }

    private UUID cantiere(UUID tenant, String responsabile) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"%s","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8), responsabile))).andExpect(status().isOk());
        return id;
    }

    private UUID persona(UUID id, String cognome, String extra) throws Exception {
        mvc.perform(put("/api/workers/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"kind":"company","firstName":"Mario","lastName":"%s","hourlyCost":25,"active":true%s}
                """.formatted(cognome, extra))).andExpect(status().isOk());
        return id;
    }

    private ResultActions compito(JwtRequestPostProcessor chi, UUID id, UUID cantiere, String extra)
            throws Exception {
        return mvc.perform(put("/api/todo-tasks/" + id).with(chi).contentType(MediaType.APPLICATION_JSON).content("""
                {"siteId":"%s","title":"Scavo plinti lato nord","details":"Fino a quota -1,20","dueDate":"%s",
                 "latitude":45.4642,"longitude":9.19,"assigneeWorkers":[],"assigneeTeams":[],"equipmentIds":[]%s}
                """.formatted(cantiere, oggi, extra)));
    }

    private ResultActions esito(String utente, UUID id, UUID compito, boolean fatto) throws Exception {
        return mvc.perform(put("/api/todo-task-outcomes/" + id).with(lavoratore(utente))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"taskId":"%s","done":%s,"note":"Finito alle 15"}
                        """.formatted(compito, fatto)));
    }

    private List<String> notificheDi(String utente) {
        AtomicReference<List<String>> r = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> r.set(jdbc.queryForList(
                "SELECT title FROM notifications WHERE audience_type = 'user' AND audience_value = ? ORDER BY created_at",
                String.class, utente)));
        return r.get();
    }

    @Test
    void theSiteManagerAssignsATaskToTheTeamAndTheWorkersFindItInTheirHours() throws Exception {
        UUID id = UUID.randomUUID();
        compito(capocantiere(tenantA), id, sito, ",\"assigneeTeams\":[\"%s\"],\"equipmentIds\":[\"%s\"]"
                .formatted(squadra, escavatore))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stage").value("assigned"))
                .andExpect(jsonPath("$.status").value("open"))
                .andExpect(jsonPath("$.assignees[0].label").value("Squadra Verdi"))
                .andExpect(jsonPath("$.equipment[0].name").value("Escavatore 14 t"))
                .andExpect(jsonPath("$.createdByName").value("Bassi Carlo"));
        // Ripetuto (outbox): idempotente, nessuna seconda notifica.
        compito(capocantiere(tenantA), id, sito, ",\"assigneeTeams\":[\"%s\"],\"equipmentIds\":[\"%s\"]"
                .formatted(squadra, escavatore)).andExpect(status().isOk());

        assertThat(notificheDi("u-capo")).containsExactly("Nuovo compito: Scavo plinti lato nord");
        assertThat(notificheDi("u-mario")).containsExactly("Nuovo compito: Scavo plinti lato nord");
        assertThat(notificheDi("u-cc")).isEmpty();

        mvc.perform(get("/api/todo-tasks/mine").with(lavoratore("u-mario")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerId").value(mario.toString()))
                .andExpect(jsonPath("$.tasks.length()").value(1))
                .andExpect(jsonPath("$.tasks[0].task.title").value("Scavo plinti lato nord"))
                .andExpect(jsonPath("$.tasks[0].task.equipment[0].name").value("Escavatore 14 t"))
                // Compito di squadra: l'esito lo manda solo il caposquadra (domanda L2).
                .andExpect(jsonPath("$.tasks[0].canReport").value(false));
        esito("u-mario", UUID.randomUUID(), id, true).andExpect(status().isNotFound());

        mvc.perform(get("/api/todo-tasks/mine").with(lavoratore("u-capo")))
                .andExpect(jsonPath("$.tasks[0].canReport").value(true));
        UUID esito = UUID.randomUUID();
        esito("u-capo", esito, id, true).andExpect(status().isOk())
                .andExpect(jsonPath("$.workerId").value(capo.toString()))
                .andExpect(jsonPath("$.done").value(true));
        esito("u-capo", esito, id, true).andExpect(status().isOk());

        // Tutti i destinatari hanno detto «fatto»: il compito è fatto; il capocantiere riceve l'esito una volta.
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                        .with(capocantiere(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].status").value("done"))
                .andExpect(jsonPath("$[0].outcomes[0].workerName").value("Verdi Mario"))
                .andExpect(jsonPath("$[0].outcomes[0].note").value("Finito alle 15"));
        assertThat(notificheDi("u-cc")).containsExactly("Fatto: Scavo plinti lato nord");
    }

    @Test
    void aPersonalTaskIsReportedByThatPersonOnly() throws Exception {
        UUID id = UUID.randomUUID();
        compito(capocantiere(tenantA), id, sito, ",\"assigneeWorkers\":[\"%s\"]".formatted(mario))
                .andExpect(status().isOk());
        esito("u-capo", UUID.randomUUID(), id, true).andExpect(status().isNotFound());
        esito("u-mario", UUID.randomUUID(), id, false).andExpect(status().isOk());
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                        .with(capocantiere(tenantA)))
                .andExpect(jsonPath("$[0].status").value("open"))
                .andExpect(jsonPath("$[0].outcomes[0].done").value(false));
        assertThat(notificheDi("u-cc")).containsExactly("Non fatto: Scavo plinti lato nord");
    }

    @Test
    void theManagerSendsATaskToTheSiteManagerWhoForwardsItToTheTeams() throws Exception {
        UUID delManager = UUID.randomUUID();
        compito(manager(), delManager, sito, ",\"stage\":\"to_site_manager\",\"assigneeTeams\":[\"%s\"]"
                .formatted(squadra)).andExpect(status().isOk())
                .andExpect(jsonPath("$.stage").value("to_site_manager"));
        // Arriva al capocantiere del cantiere, non ancora alle squadre.
        assertThat(notificheDi("u-cc")).containsExactly("Compito dal Manager: Scavo plinti lato nord");
        assertThat(notificheDi("u-capo")).isEmpty();
        mvc.perform(get("/api/todo-tasks/mine").with(lavoratore("u-capo"))).andExpect(jsonPath("$.tasks.length()").value(0));

        UUID girato = UUID.randomUUID();
        compito(capocantiere(tenantA), girato, sito, ",\"forwardedFrom\":\"%s\",\"assigneeTeams\":[\"%s\"]"
                .formatted(delManager, squadra)).andExpect(status().isOk())
                .andExpect(jsonPath("$.stage").value("assigned"))
                .andExpect(jsonPath("$.forwardedFrom").value(delManager.toString()));
        assertThat(notificheDi("u-capo")).hasSize(1);
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                        .with(capocantiere(tenantA)))
                .andExpect(jsonPath("$[?(@.id == '%s')].forwards".formatted(delManager)).value(1));

        // Un compito già assegnato non si «gira».
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"forwardedFrom\":\"%s\"".formatted(girato))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void openTasksFromPastDaysStayInTheListUntilDone() throws Exception {
        UUID ieri = UUID.randomUUID();
        mvc.perform(put("/api/todo-tasks/" + ieri).with(capocantiere(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","title":"Pulizia","dueDate":"%s","assigneeWorkers":["%s"],"assigneeTeams":[],
                         "equipmentIds":[]}
                        """.formatted(sito, oggi.minusDays(1), mario))).andExpect(status().isOk());
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/todo-tasks/mine").with(lavoratore("u-mario")))
                .andExpect(jsonPath("$.tasks.length()").value(1));

        mvc.perform(put("/api/todo-tasks/" + ieri).with(capocantiere(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","title":"Pulizia","dueDate":"%s","assigneeWorkers":["%s"],"assigneeTeams":[],
                         "equipmentIds":[],"status":"done"}
                        """.formatted(sito, oggi.minusDays(1), mario))).andExpect(status().isOk())
                .andExpect(jsonPath("$.doneBy").value("u-cc"));
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void repeatedDeleteIsIdempotentAndHidesTheTask() throws Exception {
        UUID id = UUID.randomUUID();
        compito(capocantiere(tenantA), id, sito, ",\"assigneeWorkers\":[\"%s\"]".formatted(luca))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/todo-tasks/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/todo-tasks/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(0));
        compito(capocantiere(tenantA), id, sito, "").andExpect(status().isConflict());
    }

    @Test
    void aCompanyDoesNotSeeOrUseTheDataOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        compito(capocantiere(tenantA), id, sito, ",\"assigneeWorkers\":[\"%s\"]".formatted(mario))
                .andExpect(status().isOk());
        // Cantiere, persone e attrezzature dell'azienda A non esistono per l'azienda B.
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantB))).andExpect(status().isNotFound());
        UUID sitoB = cantiere(tenantB, "u-cc");
        compito(capocantiere(tenantB), UUID.randomUUID(), sitoB, ",\"assigneeWorkers\":[\"%s\"]".formatted(mario))
                .andExpect(status().isUnprocessableEntity());
        compito(capocantiere(tenantB), UUID.randomUUID(), sitoB, ",\"equipmentIds\":[\"%s\"]".formatted(escavatore))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/todo-tasks/" + id).with(capocantiere(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void theSiteManagerOnlyManagesTheAssignedSitesAndWorkersNeedTheirPermission() throws Exception {
        // Una squadra è l'id di un caposquadra.
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(luca))
                .andExpect(status().isUnprocessableEntity());
        // Il capocantiere con ambito «assegnati» non vede il cantiere di cui non è responsabile.
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        mvc.perform(get("/api/todo-tasks").param("siteId", altroSito.toString()).param("date", oggi.toString())
                .with(capocantiere(tenantA))).andExpect(status().isNotFound());
        compito(capocantiere(tenantA), UUID.randomUUID(), altroSito, "").andExpect(status().isNotFound());
        // L'operaio non gestisce la lista; chi non è nell'elenco del personale non ha compiti.
        compito(lavoratore("u-mario"), UUID.randomUUID(), sito, "").andExpect(status().isForbidden());
        mvc.perform(get("/api/todo-tasks").param("siteId", sito.toString()).param("date", oggi.toString())
                .with(lavoratore("u-mario"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/todo-tasks/mine").with(lavoratore("u-nessuno")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.workerId").doesNotExist());
    }


    @Test
    void aTeamMustBeAnActiveSquadOfTheSameSiteInTheSameCompany() throws Exception {
        // Il vecchio id del caposquadra non è più una squadra.
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(capo))
                .andExpect(status().isUnprocessableEntity());
        // Una squadra di un altro cantiere.
        UUID capoB = persona(UUID.randomUUID(), "Blu", ",\"teamLeader\":true");
        UUID squadraAltroSito = squadra(tenantA, altroSito, capoB, "Squadra Blu");
        compito(capocantiere(tenantA), UUID.randomUUID(), sito,
                ",\"assigneeTeams\":[\"%s\"]".formatted(squadraAltroSito)).andExpect(status().isUnprocessableEntity());
        // Una squadra disattivata.
        mvc.perform(put("/api/squads/" + squadra).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"siteId\":\"%s\",\"name\":\"Squadra Verdi\",\"leaderId\":\"%s\",\"active\":false}"
                        .formatted(sito, capo))).andExpect(status().isOk());
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(squadra))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void aSquadOfAnotherCompanyCannotBeAssigned() throws Exception {
        UUID sitoB = cantiere(tenantB, "u-man");
        UUID capoB = UUID.randomUUID();
        mvc.perform(put("/api/workers/" + capoB).with(admin(tenantB)).contentType(MediaType.APPLICATION_JSON).content("""
                {"kind":"company","firstName":"Mario","lastName":"Neri","hourlyCost":25,"active":true,"teamLeader":true}
                """)).andExpect(status().isOk());
        UUID squadraB = squadra(tenantB, sitoB, capoB, "Squadra Neri");
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(squadraB))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void onlyThePeopleInTheSquadTodayAreNotified() throws Exception {
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE squadra_membri SET valid_until = ? WHERE worker_id = ?",
                java.sql.Date.valueOf(LocalDate.now().minusDays(10)), mario));
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(squadra))
                .andExpect(status().isOk());
        assertThat(notificheDi("u-capo")).containsExactly("Nuovo compito: Scavo plinti lato nord");
        assertThat(notificheDi("u-mario")).isEmpty();
    }

    @Test
    void aSquadWithoutALeaderCannotBeAssignedATask() throws Exception {
        // L'esito di una squadra lo segna il suo caposquadra: senza, il compito non si assegna alla squadra.
        UUID senzaCapo = UUID.randomUUID();
        mvc.perform(put("/api/squads/" + senzaCapo).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"siteId\":\"%s\",\"name\":\"Squadra nuova\",\"leaderId\":null,\"active\":true}"
                        .formatted(sito))).andExpect(status().isOk());
        compito(capocantiere(tenantA), UUID.randomUUID(), sito, ",\"assigneeTeams\":[\"%s\"]".formatted(senzaCapo))
                .andExpect(status().isUnprocessableEntity());
    }
}
