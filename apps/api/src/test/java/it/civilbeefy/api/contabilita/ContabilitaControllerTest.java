package it.civilbeefy.api.contabilita;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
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
 * Contabilità (voci 1.17a-b): costi industriali calcolati e scritti a mano, SAL dei subappaltatori con lucchetto,
 * permessi e ambito, isolamento tra aziende, idempotenza, regole contro il doppio conteggio.
 */
@AutoConfigureMockMvc
class ContabilitaControllerTest extends TestIntegrazioneBase {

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

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cc" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = cantiere(tenantA);
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Anna Amministra", "a@example.com", "admin");
    }

    /** Capocantiere: prepara i SAL dei subappaltatori, senza lucchetto né costi industriali. */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Carla Capo", "cc@example.com", "contabilita-passiva:view",
                "contabilita-passiva:edit");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Scuola","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private ResultActions sal(JwtRequestPostProcessor chi, UUID id, UUID cantiere, String ditta, String stato,
                              String extra) throws Exception {
        return mvc.perform(put("/api/subcontract-sals/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","companyName":"%s","number":1,"salDate":"2026-11-30","progressiveAmount":12500,
                         "amount":12500,"retention":625,"status":"%s"%s}
                        """.formatted(cantiere, ditta, stato, extra)));
    }

    private ResultActions costo(JwtRequestPostProcessor chi, UUID id, UUID cantiere, String categoria, String importo)
            throws Exception {
        return mvc.perform(put("/api/site-costs/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","category":"%s","description":"Smaltimento","amount":%s,"costDate":"2026-11-10"}
                        """.formatted(cantiere, categoria, importo)));
    }

    private ResultActions costi(JwtRequestPostProcessor chi, String query) throws Exception {
        return mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito + query).with(chi));
    }

    private void sql(String query, Object... args) {
        ContestoTenant.runAs(tenantA, () -> jdbc.update(query, args));
    }

    private UUID persona(String tipo, String nome, String ditta, String costoOrario) {
        UUID id = UUID.randomUUID();
        sql("INSERT INTO workers (id, tenant_id, kind, first_name, last_name, company_name, hourly_cost) "
                + "VALUES (?, ?, ?, ?, 'Test', ?, ?::numeric)", id, tenantA, tipo, nome, ditta, costoOrario);
        return id;
    }

    private void ore(UUID persona, String giorno, String operaio, String capocantiere) {
        sql("INSERT INTO work_hours (id, tenant_id, worker_id, site_id, work_date, worker_hours, manager_hours) "
                + "VALUES (?, ?, ?, ?, ?::date, ?::numeric, ?::numeric)", UUID.randomUUID(), tenantA, persona, sito,
                giorno, operaio, capocantiere);
    }

    /** DDT confermato con una riga di materiale caricata al prezzo indicato. */
    private UUID ddt(UUID materiale, String quantita, String prezzo) {
        UUID id = UUID.randomUUID();
        sql("INSERT INTO delivery_notes (id, tenant_id, site_id, status, uploaded_by, note_date) "
                + "VALUES (?, ?, ?, 'confirmed', 'u-cc', '2026-11-05')", id, tenantA, sito);
        sql("INSERT INTO material_movements (id, tenant_id, site_id, material_id, kind, quantity, unit_price, "
                + "delivery_note_id, movement_date) VALUES (?, ?, ?, ?, 'in', ?::numeric, ?::numeric, ?, '2026-11-05')",
                UUID.randomUUID(), tenantA, sito, materiale, quantita, prezzo, id);
        return id;
    }

    @Test
    void siteCostsAreIdempotentIsolatedAndNeedTheirPermission() throws Exception {
        UUID id = UUID.randomUUID();
        costo(admin(tenantA), id, sito, "other", "1200.50").andExpect(status().isOk());
        costo(admin(tenantA), id, sito, "other", "1200.50").andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value(1200.50));
        mvc.perform(get("/api/site-costs?siteId=" + sito).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1));
        // Un'altra azienda non lo vede, non lo modifica e non lo cancella.
        mvc.perform(get("/api/site-costs").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        costo(admin(tenantB), id, sito, "other", "1").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/site-costs/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-costs").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(1));
        // Il capocantiere non vede né scrive i costi industriali.
        mvc.perform(get("/api/site-costs").with(capocantiere(tenantA))).andExpect(status().isForbidden());
        costo(capocantiere(tenantA), UUID.randomUUID(), sito, "other", "1").andExpect(status().isForbidden());
        costi(capocantiere(tenantA), "").andExpect(status().isForbidden());
        // Voce WBS di un altro cantiere (o inesistente): rifiutata.
        mvc.perform(put("/api/site-costs/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","category":"other","description":"X","amount":1,"costDate":"2026-11-10",
                         "wbsTaskId":"%s"}
                        """.formatted(sito, UUID.randomUUID()))).andExpect(status().isUnprocessableEntity());
        // DELETE ripetuto: sempre 204.
        mvc.perform(delete("/api/site-costs/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/site-costs/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-costs").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void lockedSalCannotChangeUntilUnlockedAndOnlyApproversLockAndPay() throws Exception {
        UUID id = UUID.randomUUID();
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "draft", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.log[0].action").value("created"));
        // Il capocantiere modifica la bozza, ma non conferma né segna pagato.
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "draft", ",\"description\":\"Muratura\"")
                .andExpect(status().isOk());
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "confirmed", ",\"description\":\"Muratura\"")
                .andExpect(status().isForbidden());
        // Chi ha accounting:approve conferma: il SAL è sotto lucchetto.
        sal(admin(tenantA), id, sito, "Edil Rossi srl", "confirmed", ",\"description\":\"Muratura\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("confirmed"))
                .andExpect(jsonPath("$.confirmedBy").value("u-admin"))
                .andExpect(jsonPath("$.log[1].byName").value("Anna Amministra"));
        // Reinvio identico dalla outbox: 200 senza cambiare nulla.
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "confirmed", ",\"description\":\"Muratura\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.log.length()").value(2));
        // Modifica e cancellazione di un SAL confermato: 409, anche per chi può sbloccare.
        sal(admin(tenantA), id, sito, "Edil Rossi srl", "confirmed", ",\"description\":\"Altro\"")
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/subcontract-sals/" + id).with(capocantiere(tenantA))).andExpect(status().isConflict());
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "draft", ",\"description\":\"Altro\"")
                .andExpect(status().isForbidden());
        // Pagamento: solo chi approva, solo su un SAL confermato.
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "confirmed",
                ",\"description\":\"Muratura\",\"paidOn\":\"2026-12-30\"").andExpect(status().isForbidden());
        sal(admin(tenantA), id, sito, "Edil Rossi srl", "confirmed",
                ",\"description\":\"Muratura\",\"paidOn\":\"2026-12-30\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.paidOn").value("2026-12-30"));
        sal(admin(tenantA), UUID.randomUUID(), sito, "Edil Rossi srl", "draft", ",\"paidOn\":\"2026-12-30\"")
                .andExpect(status().isBadRequest());
        // Sblocco: torna bozza, senza pagamento, e si cancella; DELETE ripetuto 204.
        sal(admin(tenantA), id, sito, "Edil Rossi srl", "draft", ",\"description\":\"Muratura\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.paidOn").isEmpty());
        mvc.perform(delete("/api/subcontract-sals/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/subcontract-sals/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/subcontract-sals").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void salsAreIsolatedFollowTheScopeAndHaveADueDate() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/site-contract-data/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"overheadPct\":13,\"profitPct\":10,\"paymentDays\":60}")).andExpect(status().isOk());
        sal(admin(tenantA), id, sito, "Edil Rossi srl", "confirmed", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.dueDate").value("2027-01-29"));
        // Altra azienda: non vede, non scrive (cantiere sconosciuto), il DELETE non tocca nulla.
        mvc.perform(get("/api/subcontract-sals").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/site-contract-data").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        sal(admin(tenantB), UUID.randomUUID(), sito, "X", "draft", "").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/subcontract-sals/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/subcontract-sals?siteId=" + sito).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1));
        // Ambito «assegnati»: il capocantiere non vede i SAL dei cantieri che non gli sono assegnati.
        ContestoTenant.runAs(tenantA, () -> jdbc.update("DELETE FROM user_roles WHERE tenant_id = ? AND user_id = 'u-cc'",
                tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                + "SELECT tenant_id, 'u-cc', id FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'",
                tenantA));
        mvc.perform(get("/api/subcontract-sals").with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(0));
        sal(capocantiere(tenantA), id, sito, "Edil Rossi srl", "confirmed", "").andExpect(status().isNotFound());
        sal(capocantiere(tenantA), UUID.randomUUID(), sito, "Y", "draft", "")
                .andExpect(status().isUnprocessableEntity());
        // Il capocantiere non modifica i dati del contratto.
        mvc.perform(put("/api/site-contract-data/" + sito).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("{\"paymentDays\":1}")).andExpect(status().isForbidden());
    }

    @Test
    void industrialCostsCountEachCostOnce() throws Exception {
        mvc.perform(put("/api/site-contract-data/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"overheadPct\":10,\"profitPct\":10}")).andExpect(status().isOk());
        // Manodopera: contano le ore del capocantiere se ci sono, altrimenti quelle dell'operaio.
        UUID mario = persona("company", "Mario", null, "30");
        ore(mario, "2026-11-03", "8", null);
        ore(mario, "2026-11-04", "8", "6");
        UUID senzaCosto = persona("company", "Gino", null, "0");
        ore(senzaCosto, "2026-11-03", "8", null);
        // Subappalto: ore di una ditta senza SAL contano; quelle di una ditta pagata a SAL no.
        UUID bianchi = persona("subcontract", "Luca", "Impianti Bianchi", "25");
        ore(bianchi, "2026-11-03", "10", null);
        UUID rossi = persona("subcontract", "Ugo", "Edil Rossi srl", "28");
        ore(rossi, "2026-11-03", "10", null);
        UUID salRossi = UUID.randomUUID();
        // Materiali: due DDT; il secondo entra in un SAL di fornitura e posa e non conta più nei materiali.
        UUID mattoni = UUID.randomUUID();
        sql("INSERT INTO materials (id, tenant_id, name, unit, unit_cost) VALUES (?, ?, 'Mattoni', 'pz', 0.5)",
                mattoni, tenantA);
        ddt(mattoni, "1000", null);
        UUID ddtPosa = ddt(mattoni, "400", "0.40");
        sal(admin(tenantA), salRossi, sito, "Edil Rossi srl", "confirmed", """
                ,"supplyAndInstall":true,"deliveryNotes":[{"deliveryNoteId":"%s"},
                 {"description":"Posa in opera","amount":2000}]""".formatted(ddtPosa)).andExpect(status().isOk());
        // Lo stesso DDT non entra in un secondo SAL.
        sal(admin(tenantA), UUID.randomUUID(), sito, "Altra ditta", "draft", """
                ,"supplyAndInstall":true,"deliveryNotes":[{"deliveryNoteId":"%s"}]""".formatted(ddtPosa))
                .andExpect(status().isConflict());
        // Un SAL in bozza non conta.
        sal(admin(tenantA), UUID.randomUUID(), sito, "Impianti Bianchi", "draft", "").andExpect(status().isOk());
        // Attrezzature: noleggio dall'1 al 10 novembre 2026 a 50 €/giorno, restituito: 7 giorni lavorativi (l'1 è
        // domenica e Ognissanti, 7 e 8 sono sabato e domenica), indipendenti dalle ore (voce 1.16f).
        sql("INSERT INTO equipment (id, tenant_id, name, origin, site_id, rental_from, returned_on, rental_rate, "
                + "rental_rate_unit) VALUES (?, ?, 'Gru', 'rented', ?, '2026-11-01', '2026-11-10', 50, 'day')",
                UUID.randomUUID(), tenantA, sito);
        costo(admin(tenantA), UUID.randomUUID(), sito, "other", "300").andExpect(status().isOk());

        // 8×30 + 6×30 = 420; Luca 250; SAL 12500; mattoni 1000×0,5 = 500; gru 7×50 = 350; altro 300. Totale 14320.
        costi(admin(tenantA), "&from=2026-11-01&to=2026-11-30").andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0].category").value("labour"))
                .andExpect(jsonPath("$.categories[0].total").value(420.0))
                .andExpect(jsonPath("$.categories[1].total").value(12750.0))
                .andExpect(jsonPath("$.categories[2].total").value(500.0))
                .andExpect(jsonPath("$.categories[3].total").value(350.0))
                .andExpect(jsonPath("$.categories[4].total").value(300.0))
                .andExpect(jsonPath("$.total").value(14320.0))
                .andExpect(jsonPath("$.overhead").value(1432.0))
                .andExpect(jsonPath("$.profit").value(1575.2))
                .andExpect(jsonPath("$.grandTotal").value(17327.2))
                .andExpect(jsonPath("$.warnings[0]").value("Persone senza costo orario: Gino Test"))
                .andExpect(jsonPath("$.notes[0]").value("Ore non contate perché la ditta è pagata a SAL: Edil Rossi srl"));
        // Periodo che finisce prima di tutto: niente costi.
        costi(admin(tenantA), "&to=2026-10-31").andExpect(jsonPath("$.total").value(0.0));
        // Altra azienda: il cantiere non esiste.
        mvc.perform(get("/api/accounting/industrial-costs?siteId=" + sito).with(admin(tenantB)))
                .andExpect(status().isUnprocessableEntity());
        // Sbloccato il SAL di fornitura e posa, il DDT torna nei materiali e le ore della ditta tornano a contare.
        sal(admin(tenantA), salRossi, sito, "Edil Rossi srl", "draft", """
                ,"supplyAndInstall":true,"deliveryNotes":[{"deliveryNoteId":"%s"}]""".formatted(ddtPosa))
                .andExpect(status().isOk());
        costi(admin(tenantA), "&from=2026-11-01&to=2026-11-30")
                .andExpect(jsonPath("$.categories[1].total").value(530.0))
                .andExpect(jsonPath("$.categories[2].total").value(660.0));
    }
}
