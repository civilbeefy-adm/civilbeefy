package it.civilbeefy.api.materiali;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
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
 * Materiali e DDT (voce 1.14a): caricamento dell'operaio, conferma del capocantiere con i movimenti, modifica che li
 * sostituisce, priorità della WBS, Duplica, materiali nuovi, isolamento tra aziende, ambito «assegnati», idempotenza,
 * permessi e controllo di riga delle foto.
 */
@AutoConfigureMockMvc
class DdtControllerTest extends TestIntegrazioneBase {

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
    @Autowired
    DdtService ddtService;

    UUID tenantA;
    UUID tenantB;
    UUID sito;
    UUID altroSito;
    UUID scavi;
    UUID strutture;
    UUID wbsAltroSito;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cc" }) {
                assegna(t, utente, "admin");
            }
            assegna(t, "u-op", "operaio");
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO app_users (tenant_id, user_id, name) VALUES (?, 'u-cc', 'Capocantiere')", t));
        }
        sito = cantiere(tenantA, "u-cc");
        altroSito = cantiere(tenantA, "u-cc");
        scavi = attivita(sito, "Scavi");
        strutture = attivita(sito, "Strutture");
        wbsAltroSito = attivita(altroSito, "Altro");
        // L'operaio ha ambito «assegnati»: vede il cantiere su cui è impegnata la sua scheda personale.
        ContestoTenant.runAs(tenantA, () -> jdbc.update("INSERT INTO workers (id, tenant_id, first_name, last_name, "
                + "user_id, site_id) VALUES (?, ?, 'Mario', 'Rossi', 'u-op', ?)", UUID.randomUUID(), tenantA, sito));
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
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com", "materiali-ddt:view",
                "materiali-ddt:edit", "materiali-elenco:view", "materiali-elenco:edit");
    }

    private JwtRequestPostProcessor operaio(UUID tenant) {
        return JwtDiTest.person(tenant, "u-op", "Operaio", "op@example.com", "materiali-carica-ddt:view",
                "materiali-carica-ddt:edit");
    }

    private UUID cantiere(UUID tenant, String responsabile) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"%s","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8), responsabile))).andExpect(status().isOk());
        return id;
    }

    private UUID attivita(UUID site, String nome) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/site-tasks/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","name":"%s","startDate":"2026-01-01","endDate":"2026-02-01","progress":0,
                         "milestone":false,"sortOrder":0}
                        """.formatted(site, nome))).andExpect(status().isOk());
        return id;
    }

    private ResultActions ddt(JwtRequestPostProcessor chi, UUID id, String stato, String wbsDdt, String righe)
            throws Exception {
        return mvc.perform(put("/api/delivery-notes/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","supplierName":"Edilizia Rossi","number":"123/A","noteDate":"2026-12-07",
                         "wbsTaskId":%s,"status":"%s","lines":[%s],"notes":"Scaricato al cancello"}
                        """.formatted(sito, wbsDdt == null ? "null" : "\"" + wbsDdt + "\"", stato, righe)));
    }

    private static String riga(UUID id, String descrizione, String quantita, String wbs, String materiale) {
        return """
                {"id":"%s","description":"%s","quantity":%s,"unit":"sacchi","uncertain":false,"unitPrice":4.5,
                 "wbsTaskId":%s,"materialId":%s}
                """.formatted(id, descrizione, quantita, wbs == null ? "null" : "\"" + wbs + "\"",
                materiale == null ? "null" : "\"" + materiale + "\"");
    }

    private List<Map<String, Object>> movimenti(UUID ddt) {
        return come(() -> jdbc.queryForList(
                "SELECT quantity, wbs_task_id, material_id FROM material_movements WHERE delivery_note_id = ? "
                        + "AND deleted_at IS NULL ORDER BY quantity DESC", ddt));
    }

    /** Esegue nel contesto dell'azienda A e restituisce il risultato. */
    private <T> T come(java.util.function.Supplier<T> azione) {
        java.util.concurrent.atomic.AtomicReference<T> r = new java.util.concurrent.atomic.AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> r.set(azione.get()));
        return r.get();
    }

    @Test
    void theWorkerUploadsAndTheSiteManagerConfirmsWritingMovementsAndNewMaterials() throws Exception {
        UUID id = UUID.randomUUID();
        ddt(operaio(tenantA), id, "to_review", null, "").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("to_review"))
                .andExpect(jsonPath("$.notes").value("Scaricato al cancello"));
        // L'operaio non conferma e non vede l'elenco dei DDT, ma vede i suoi.
        ddt(operaio(tenantA), id, "confirmed", null, riga(UUID.randomUUID(), "Cemento", "10", null, null))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/delivery-notes").with(operaio(tenantA))).andExpect(status().isForbidden());
        mvc.perform(get("/api/delivery-notes/mine").with(operaio(tenantA))).andExpect(status().isOk())
                .andExpect(jsonPath("$.notes[0].id").value(id.toString()));
        mvc.perform(get("/api/delivery-notes").param("status", "to_review").with(capocantiere(tenantA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(1));

        UUID r1 = UUID.randomUUID();
        UUID r2 = UUID.randomUUID();
        ddt(capocantiere(tenantA), id, "confirmed", null,
                riga(r1, "Cemento 32,5", "10", scavi.toString(), null) + "," + riga(r2, "Cemento 32,5", "5", null, null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("confirmed"))
                .andExpect(jsonPath("$.confirmedByName").value("Capocantiere"))
                .andExpect(jsonPath("$.lines[0].materialId").isNotEmpty());
        // Stesso nome nelle due righe: una sola scheda nuova, con il prezzo della bolla.
        mvc.perform(get("/api/materials").with(capocantiere(tenantA))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].name").value("Cemento 32,5"))
                .andExpect(jsonPath("$[0].unitCost").value(4.5))
                .andExpect(jsonPath("$[0].quantityIn").value(15));
        assertThat(movimenti(id)).hasSize(2);
        // L'operaio non modifica più un DDT confermato.
        ddt(operaio(tenantA), id, "to_review", null, "").andExpect(status().isConflict());
    }

    @Test
    void savingAConfirmedNoteReplacesItsMovementsAndAnIdenticalResendChangesNothing() throws Exception {
        UUID id = UUID.randomUUID();
        UUID r1 = UUID.randomUUID();
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(r1, "Ghiaia", "10", null, null))
                .andExpect(status().isOk()).andExpect(jsonPath("$.modifiedByName").isEmpty());
        // Reinvio identico dalla outbox (senza il materiale abbinato dal server): nessuna modifica.
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(r1, "Ghiaia", "10", null, null))
                .andExpect(status().isOk()).andExpect(jsonPath("$.modifiedByName").isEmpty());
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(r1, "Ghiaia", "4", null, null))
                .andExpect(status().isOk()).andExpect(jsonPath("$.modifiedByName").value("Capocantiere"));
        assertThat(movimenti(id)).hasSize(1);
        assertThat((BigDecimal) movimenti(id).get(0).get("quantity")).isEqualByComparingTo("4");
        mvc.perform(get("/api/materials").param("siteId", sito.toString()).with(capocantiere(tenantA)))
                .andExpect(jsonPath("$[0].quantityIn").value(4));
        // Un DDT confermato non torna da controllare.
        ddt(capocantiere(tenantA), id, "to_review", null, riga(r1, "Ghiaia", "4", null, null))
                .andExpect(status().isUnprocessableEntity());
        // Copia vecchia: 409 con lo stato attuale.
        mvc.perform(put("/api/delivery-notes/" + id).with(capocantiere(tenantA)).header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"siteId":"%s","status":"confirmed","lines":[%s]}
                                """.formatted(sito, riga(r1, "Ghiaia", "7", null, null))))
                .andExpect(status().isConflict());
    }

    @Test
    void wbsComesFromTheLineThenTheNoteThenTheLastUsedForTheMaterialAndDuplicaSplitsTheQuantity() throws Exception {
        UUID primo = UUID.randomUUID();
        UUID gruppo = UUID.randomUUID();
        String duplicate = """
                {"id":"%s","description":"Ferro B450C","quantity":60,"unit":"kg","uncertain":false,"wbsTaskId":"%s",
                 "splitGroup":"%s","originalQuantity":100},
                {"id":"%s","description":"Ferro B450C","quantity":40,"unit":"kg","uncertain":false,
                 "splitGroup":"%s","originalQuantity":100}
                """.formatted(UUID.randomUUID(), scavi, gruppo, UUID.randomUUID(), gruppo);
        ddt(capocantiere(tenantA), primo, "confirmed", strutture.toString(), duplicate).andExpect(status().isOk());
        assertThat(movimenti(primo)).extracting(m -> m.get("wbs_task_id")).containsExactly(scavi, strutture);

        // Nuovo DDT senza WBS né sulla riga né sul DDT: l'ultima usata per il ferro in questo cantiere.
        UUID secondo = UUID.randomUUID();
        UUID ferro = (UUID) movimenti(primo).get(0).get("material_id");
        ddt(capocantiere(tenantA), secondo, "confirmed", null,
                riga(UUID.randomUUID(), "Ferro B450C", "20", null, ferro.toString())).andExpect(status().isOk());
        assertThat(movimenti(secondo).get(0).get("wbs_task_id")).isIn(scavi, strutture);

        // Voce WBS di un altro cantiere: rifiutata.
        ddt(capocantiere(tenantA), UUID.randomUUID(), "to_review", wbsAltroSito.toString(), "")
                .andExpect(status().isUnprocessableEntity());
        // Voci WBS del cantiere con il codice gerarchico.
        mvc.perform(get("/api/delivery-notes/wbs").param("siteId", sito.toString()).with(capocantiere(tenantA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].code").value("1"));
    }

    @Test
    void discardingIsLogicalRepeatableAndRemovesTheMovements() throws Exception {
        UUID id = UUID.randomUUID();
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(UUID.randomUUID(), "Sabbia", "3", null, null))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/delivery-notes/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/delivery-notes/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        assertThat(movimenti(id)).isEmpty();
        mvc.perform(get("/api/delivery-notes/" + id).with(capocantiere(tenantA))).andExpect(status().isNotFound());
        // Reinvio dalla outbox dopo lo scarto: non lo fa rinascere.
        ddt(capocantiere(tenantA), id, "to_review", null, "").andExpect(status().isConflict());

        // L'operaio scarta solo i suoi DDT ancora da controllare.
        UUID suo = UUID.randomUUID();
        ddt(operaio(tenantA), suo, "to_review", null, "").andExpect(status().isOk());
        mvc.perform(delete("/api/delivery-notes/" + suo).with(operaio(tenantA))).andExpect(status().isNoContent());
        UUID delCapo = UUID.randomUUID();
        ddt(capocantiere(tenantA), delCapo, "to_review", null, "").andExpect(status().isOk());
        mvc.perform(delete("/api/delivery-notes/" + delCapo).with(operaio(tenantA))).andExpect(status().isNotFound());
    }

    @Test
    void aTenantDoesNotSeeTheNotesOrMaterialsOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(UUID.randomUUID(), "Calce", "2", null, null))
                .andExpect(status().isOk());
        mvc.perform(get("/api/delivery-notes/" + id).with(capocantiere(tenantB))).andExpect(status().isNotFound());
        ddt(capocantiere(tenantB), id, "to_review", null, "").andExpect(status().isNotFound());
        mvc.perform(get("/api/delivery-notes").with(capocantiere(tenantB)))
                .andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/materials").with(capocantiere(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete("/api/delivery-notes/" + id).with(capocantiere(tenantB))).andExpect(status().isNotFound());
    }

    @Test
    void assignedScopeSeesOnlyOwnSitesAndCostsNeedTheMaterialsList() throws Exception {
        UUID id = UUID.randomUUID();
        ddt(capocantiere(tenantA), id, "confirmed", null, riga(UUID.randomUUID(), "Mattoni", "100", null, null))
                .andExpect(status().isOk());
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        assegna(tenantA, "u-altro", "capocantiere");
        JwtRequestPostProcessor altro = JwtDiTest.person(tenantA, "u-altro", "Altro", "x@example.com",
                "materiali-ddt:view", "materiali-ddt:edit");
        mvc.perform(get("/api/delivery-notes").with(altro)).andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/delivery-notes/" + id).with(altro)).andExpect(status().isNotFound());
        ddt(altro, UUID.randomUUID(), "to_review", null, "").andExpect(status().isNotFound());
        // Senza l'elenco materiali: l'elenco serve per abbinare le righe, ma senza costi né quantità di altri cantieri.
        mvc.perform(get("/api/materials").with(altro)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].unitCost").isEmpty())
                .andExpect(jsonPath("$[0].quantityIn").value(0));
        JwtRequestPostProcessor soloLettura = JwtDiTest.person(tenantA, "u-admin", "Amm", "a@example.com",
                "materiali-ddt:view");
        mvc.perform(get("/api/delivery-notes/" + id).with(soloLettura)).andExpect(status().isOk());
        ddt(soloLettura, id, "confirmed", null, "").andExpect(status().isForbidden());
        mvc.perform(put("/api/materials/" + UUID.randomUUID()).with(soloLettura)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"X\",\"unit\":\"pz\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void materialNamesAreUniqueAndDeletingIsRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        String corpo = "{\"name\":\"Tubo PVC 110\",\"unit\":\"m\",\"unitCost\":3.2,\"category\":\"Idraulica\"}";
        mvc.perform(put("/api/materials/" + id).with(capocantiere(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content(corpo)).andExpect(status().isOk());
        mvc.perform(put("/api/materials/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content(corpo.replace("Tubo PVC", "tubo pvc")))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/materials/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/materials/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(put("/api/materials/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content(corpo)).andExpect(status().isOk());
    }

    @Test
    void photosFollowTheNoteRules() throws Exception {
        UUID id = UUID.randomUUID();
        Set<String> op = Set.of("materiali-carica-ddt:view", "materiali-carica-ddt:edit");
        Set<String> cc = Set.of("materiali-ddt:view", "materiali-ddt:edit");
        // Foto scattata offline prima che il DDT arrivi: la può allegare chi carica DDT.
        assertThat(come(() -> ddtService.puoAccedere(id, "u-op", op, true))).isTrue();
        assertThat(come(() -> ddtService.puoAccedere(id, "u-op", Set.of(), true))).isFalse();
        ddt(operaio(tenantA), id, "to_review", null, "").andExpect(status().isOk());
        assertThat(come(() -> ddtService.puoAccedere(id, "u-op", op, false))).isTrue();
        assertThat(come(() -> ddtService.puoAccedere(id, "u-cc", cc, false))).isTrue();
        // Un altro operaio non vede le foto dei DDT dei colleghi.
        assertThat(come(() -> ddtService.puoAccedere(id, "u-altro-op", op, false))).isFalse();
    }
}
