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

/** Gantt del cantiere: isolamento tra tenant, ambito, permessi, dipendenze e idempotenza (voce 1.10). */
@AutoConfigureMockMvc
class AttivitaCantiereControllerTest extends TestIntegrazioneBase {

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
        creaCantiere(tenantA, cantiere, "C-01", null);
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private void creaCantiere(UUID tenant, UUID id, String codice, String responsabile) throws Exception {
        String json = """
                {"dati":{"code":"%s","name":"Ponte","amount":1,"bidCost":1,"status":"running","progress":0,
                 "managerId":%s,"costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(codice, responsabile == null ? "null" : "\"" + responsabile + "\"");
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isOk());
    }

    private static String attivita(UUID sito, String nome, String inizio, String fine, String dipende) {
        return """
                {"siteId":"%s","name":"%s","startDate":"%s","endDate":"%s","progress":20,"links":[%s]}
                """.formatted(sito, nome, inizio, fine, dipende);
    }

    private static String fs(UUID id) {
        return "{\"id\":\"%s\",\"type\":\"FS\",\"lag\":0}".formatted(id);
    }

    private static String figlia(UUID sito, UUID padre, String nome, String inizio, String fine, int avanzamento) {
        return """
                {"siteId":"%s","parentId":"%s","name":"%s","startDate":"%s","endDate":"%s","progress":%d,"links":[]}
                """.formatted(sito, padre, nome, inizio, fine, avanzamento);
    }

    private void salva(UUID tenant, UUID id, String json) throws Exception {
        mvc.perform(put("/api/site-tasks/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content(json)).andExpect(status().isOk());
    }

    @Test
    void upsertIsIdempotentAndListedByStart() throws Exception {
        UUID b = UUID.randomUUID();
        UUID a = UUID.randomUUID();
        salva(tenantA, b, attivita(cantiere, "Finiture", "2026-03-01", "2026-03-31", ""));
        salva(tenantA, a, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));
        salva(tenantA, a, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));

        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("Scavi"));
    }

    @Test
    void aTenantDoesNotSeeTheTasksOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));

        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantB)))
                .andExpect(status().isNotFound());
        // Non si scrive su un cantiere altrui, e il DELETE non rivela né tocca nulla.
        mvc.perform(put("/api/site-tasks/" + UUID.randomUUID()).with(admin(tenantB))
                .contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "X", "2026-01-01", "2026-01-02", ""))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/site-tasks/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void deleteIsLogicalAndRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));
        mvc.perform(delete("/api/site-tasks/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/site-tasks/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void endBeforeStartIsRejected() throws Exception {
        mvc.perform(put("/api/site-tasks/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "Scavi", "2026-02-10", "2026-01-10", ""))).andExpect(status().isBadRequest());
    }

    @Test
    void dependenciesMustBeSoundAndAcyclic() throws Exception {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        salva(tenantA, a, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));
        salva(tenantA, b, attivita(cantiere, "Fondazioni", "2026-02-11", "2026-03-10", fs(a)));

        // Ciclo diretto A → B → A e dipendenza da sé stessa.
        mvc.perform(put("/api/site-tasks/" + a).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", fs(b))))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(put("/api/site-tasks/" + a).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", fs(a))))
                .andExpect(status().isUnprocessableEntity());
        // Una precedente di un altro cantiere è rifiutata.
        UUID altroCantiere = UUID.randomUUID();
        creaCantiere(tenantA, altroCantiere, "C-02", null);
        UUID x = UUID.randomUUID();
        salva(tenantA, x, attivita(altroCantiere, "Altro", "2026-01-10", "2026-02-10", ""));
        mvc.perform(put("/api/site-tasks/" + b).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "Fondazioni", "2026-02-11", "2026-03-10", fs(x))))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void permissionsAndAssignedScope() throws Exception {
        UUID altro = UUID.randomUUID();
        creaCantiere(tenantA, altro, "C-03", "u-altro");
        JwtRequestPostProcessor lettore = JwtDiTest.person(tenantA, "u-lettore", "L", "l@example.com", "gantt-diagramma:view");

        // Chi consulta non scrive.
        mvc.perform(put("/api/site-tasks/" + UUID.randomUUID()).with(lettore).contentType(MediaType.APPLICATION_JSON)
                .content(attivita(cantiere, "X", "2026-01-01", "2026-01-02", ""))).andExpect(status().isForbidden());
        // Senza permesso non si legge.
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString())
                .with(JwtDiTest.person(tenantA, "u-nessuno", "N", "n@example.com", "cantieri-elenco:view")))
                .andExpect(status().isForbidden());
    }

    @Test
    void groupDatesAndProgressComeFromChildrenAndDeleteCascades() throws Exception {
        UUID gruppo = UUID.randomUUID();
        UUID uno = UUID.randomUUID();
        UUID due = UUID.randomUUID();
        salva(tenantA, gruppo, attivita(cantiere, "Strutture", "2030-01-01", "2030-01-01", ""));
        salva(tenantA, uno, figlia(cantiere, gruppo, "Fondazioni", "2026-01-01", "2026-01-10", 100));
        salva(tenantA, due, figlia(cantiere, gruppo, "Elevazione", "2026-01-11", "2026-01-30", 0));

        // Le date scelte per il gruppo sono ignorate: contano quelle dei figli.
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.id=='%s')].startDate".formatted(gruppo)).value("2026-01-01"))
                .andExpect(jsonPath("$[?(@.id=='%s')].endDate".formatted(gruppo)).value("2026-01-30"))
                .andExpect(jsonPath("$[?(@.id=='%s')].progress".formatted(gruppo)).value(33));

        // Spostando un figlio il gruppo si aggiorna.
        salva(tenantA, due, figlia(cantiere, gruppo, "Elevazione", "2026-01-11", "2026-02-28", 0));
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.id=='%s')].endDate".formatted(gruppo)).value("2026-02-28"));

        // Cancellando il gruppo spariscono anche i figli; il DELETE ripetuto è innocuo.
        mvc.perform(delete("/api/site-tasks/" + gruppo).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/site-tasks/" + gruppo).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void deletingAPredecessorRemovesItsLinks() throws Exception {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        salva(tenantA, a, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));
        salva(tenantA, b, attivita(cantiere, "Fondazioni", "2026-02-11", "2026-03-10", fs(a)));
        mvc.perform(delete("/api/site-tasks/" + a).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].links.length()").value(0));
    }

    @Test
    void milestoneIsASingleDayWithoutChildren() throws Exception {
        UUID m = UUID.randomUUID();
        mvc.perform(put("/api/site-tasks/" + m).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Collaudo","startDate":"2026-05-01","endDate":"2026-05-03","progress":0,
                         "milestone":true,"links":[]}
                        """.formatted(cantiere))).andExpect(status().isBadRequest());
        mvc.perform(put("/api/site-tasks/" + m).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Collaudo","startDate":"2026-05-01","endDate":"2026-05-01","progress":0,
                         "milestone":true,"color":"error","assignee":"Mario","links":[]}
                        """.formatted(cantiere))).andExpect(status().isOk())
                .andExpect(jsonPath("$.milestone").value(true)).andExpect(jsonPath("$.color").value("error"));
        mvc.perform(put("/api/site-tasks/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON)
                .content(figlia(cantiere, m, "Dentro", "2026-05-01", "2026-05-01", 0)))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void manualOrderBeatsStartDateAmongSiblings() throws Exception {
        UUID primo = UUID.randomUUID();
        UUID secondo = UUID.randomUUID();
        salva(tenantA, primo, attivita(cantiere, "Scavi", "2026-01-10", "2026-02-10", ""));
        mvc.perform(put("/api/site-tasks/" + secondo).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Rilievi","startDate":"2026-03-01","endDate":"2026-03-05","progress":0,
                         "sortOrder":0,"links":[]}
                        """.formatted(cantiere))).andExpect(status().isOk());
        // A parità di ordine vale l'inizio; con un ordine più alto «Scavi» scende dopo «Rilievi».
        mvc.perform(put("/api/site-tasks/" + primo).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Scavi","startDate":"2026-01-10","endDate":"2026-02-10","progress":0,
                         "sortOrder":20,"links":[]}
                        """.formatted(cantiere))).andExpect(status().isOk());
        mvc.perform(get("/api/site-tasks").param("siteId", cantiere.toString()).with(admin(tenantA)))
                .andExpect(jsonPath("$[0].name").value("Rilievi"))
                .andExpect(jsonPath("$[1].sortOrder").value(20));
        mvc.perform(put("/api/site-tasks/" + primo).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"Scavi","startDate":"2026-01-10","endDate":"2026-02-10","progress":0,
                         "sortOrder":-1,"links":[]}
                        """.formatted(cantiere))).andExpect(status().isBadRequest());
    }
}
