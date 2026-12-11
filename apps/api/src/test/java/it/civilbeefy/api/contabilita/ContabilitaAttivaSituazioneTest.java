package it.civilbeefy.api.contabilita;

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
 * Contabilità attiva (voce 1.17c) e situazione cantiere (voce 1.17d): idempotenza, isolamento tra aziende, permessi e
 * ambito del capocantiere, collegamenti (liste in economia, riserve e accordi), numeri automatici A1/A4/P1 senza doppi
 * conteggi, lucchetto con fotografia dei numeri.
 */
@AutoConfigureMockMvc
class ContabilitaAttivaSituazioneTest extends TestIntegrazioneBase {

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
            for (String utente : new String[] { "u-admin", "u-cc", "u-sit" }) {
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

    /** Capocantiere: prepara SAL e liste in economia, senza incassi né altri tipi. */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Carla Capo", "cc@example.com", "contabilita-attiva:view",
                "contabilita-attiva:edit");
    }

    /** Modifica la situazione ma non ha il lucchetto. */
    private JwtRequestPostProcessor senzaLucchetto(UUID tenant) {
        return JwtDiTest.person(tenant, "u-sit", "Sara Situa", "s@example.com", "contabilita-situazione:view",
                "contabilita-situazione:edit");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Scuola","client":"Comune","amount":1000000,"bidCost":0,
                 "status":"running","progress":0,"costsManual":0,"invoicedManual":0,"collectedManual":0,
                 "thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private ResultActions doc(JwtRequestPostProcessor chi, UUID id, String json) throws Exception {
        return mvc.perform(put("/api/active-documents/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content(json));
    }

    private String sal(String numero, String data, String importo, String incassato) {
        return """
                {"siteId":"%s","kind":"sal","number":"%s","docDate":"%s","amount":%s,"vatRate":10,
                 "collectedOn":%s}
                """.formatted(sito, numero, data, importo, incassato == null ? "null" : "\"" + incassato + "\"");
    }

    private String lista(UUID salId, String data, String importo) {
        return """
                {"siteId":"%s","kind":"economy_list","number":"L1","docDate":"%s","amount":%s,"salId":%s}
                """.formatted(sito, data, importo, salId == null ? "null" : "\"" + salId + "\"");
    }

    private String riserva(String numero, String richiesto) {
        return """
                {"siteId":"%s","kind":"reserve","number":"%s","docDate":"2026-10-01","requestedAmount":%s}
                """.formatted(sito, numero, richiesto);
    }

    private String accordo(String numero, String data, String importo, UUID... riserve) {
        StringBuilder ids = new StringBuilder();
        for (UUID r : riserve) {
            ids.append(ids.isEmpty() ? "" : ",").append('"').append(r).append('"');
        }
        return """
                {"siteId":"%s","kind":"settlement","number":"%s","docDate":"%s","amount":%s,"settledReserves":[%s]}
                """.formatted(sito, numero, data, importo, ids);
    }

    private void costo(String data, String importo) throws Exception {
        mvc.perform(put("/api/site-costs/" + UUID.randomUUID()).with(admin(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","category":"other","description":"Costo","amount":%s,"costDate":"%s"}
                        """.formatted(sito, importo, data))).andExpect(status().isOk());
    }

    private ResultActions situazione(JwtRequestPostProcessor chi, UUID id, String stato, String righe)
            throws Exception {
        return mvc.perform(put("/api/site-statements/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","asOf":"2026-11-30","companySharePct":100,"variations":0,"advance":0,
                         "overheadPeriods":[{"label":"Fino al 2025","toYear":2025,"pct":13},
                                            {"label":"Dal 2026","toYear":null,"pct":6.5}],
                         "bidProfit":50000,"status":"%s","rows":[%s]}
                        """.formatted(sito, stato, righe)));
    }

    @Test
    void activeDocumentsAreIdempotentIsolatedAndKeepTheirLinks() throws Exception {
        UUID sal = UUID.randomUUID();
        doc(admin(tenantA), sal, sal("1", "2026-09-30", "100000", null)).andExpect(status().isOk());
        doc(admin(tenantA), sal, sal("1", "2026-09-30", "100000", null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(0));
        // Lista in economia: va collegata a un SAL dello stesso cantiere.
        doc(admin(tenantA), UUID.randomUUID(), lista(null, "2026-10-05", "5000")).andExpect(status().isBadRequest());
        doc(admin(tenantA), UUID.randomUUID(), lista(UUID.randomUUID(), "2026-10-05", "5000"))
                .andExpect(status().isUnprocessableEntity());
        UUID lista = UUID.randomUUID();
        doc(admin(tenantA), lista, lista(sal, "2026-10-05", "5000")).andExpect(status().isOk());
        // Accordo bonario: chiude riserve dello stesso cantiere, ciascuna in un solo accordo.
        UUID r1 = UUID.randomUUID();
        doc(admin(tenantA), r1, riserva("R1", "30000")).andExpect(status().isOk());
        UUID accordo = UUID.randomUUID();
        doc(admin(tenantA), accordo, accordo("AB1", "2026-11-10", "18000", r1)).andExpect(status().isOk())
                .andExpect(jsonPath("$.settledAmount").value(30000));
        doc(admin(tenantA), UUID.randomUUID(), accordo("AB2", "2026-11-11", "1", r1)).andExpect(status().isConflict());
        // Tipo e cantiere non cambiano.
        doc(admin(tenantA), sal, lista(sal, "2026-10-05", "1")).andExpect(status().isUnprocessableEntity());
        // Cancellazioni: non si perdono i collegamenti; DELETE ripetuto idempotente.
        mvc.perform(delete("/api/active-documents/" + r1).with(admin(tenantA))).andExpect(status().isConflict());
        mvc.perform(delete("/api/active-documents/" + sal).with(admin(tenantA))).andExpect(status().isConflict());
        mvc.perform(delete("/api/active-documents/" + lista).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/active-documents/" + lista).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/active-documents/" + sal).with(admin(tenantA))).andExpect(status().isNoContent());
        // Incasso.
        UUID fattura = UUID.randomUUID();
        doc(admin(tenantA), fattura, """
                {"siteId":"%s","kind":"invoice","number":"F12","docDate":"2026-10-10","amount":100000,"vatRate":10,
                 "dueDate":"2026-12-09","collectedOn":"2026-12-01"}
                """.formatted(sito)).andExpect(status().isOk()).andExpect(jsonPath("$.collected").value(true));
        doc(admin(tenantA), UUID.randomUUID(), """
                {"siteId":"%s","kind":"reserve","number":"R9","docDate":"2026-10-10","requestedAmount":1,
                 "collectedOn":"2026-12-01"}
                """.formatted(sito)).andExpect(status().isBadRequest());
        // Altra azienda: non vede, non scrive, il DELETE non tocca nulla.
        mvc.perform(get("/api/active-documents").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        doc(admin(tenantB), UUID.randomUUID(), sal("2", "2026-10-31", "1", null))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/active-documents/" + fattura).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/active-documents?siteId=" + sito).with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(3));
    }

    @Test
    void siteManagerPreparesOnlySalsAndEconomyListsWithoutCollecting() throws Exception {
        UUID fattura = UUID.randomUUID();
        doc(admin(tenantA), fattura, """
                {"siteId":"%s","kind":"invoice","number":"F1","docDate":"2026-10-10","amount":1000}
                """.formatted(sito)).andExpect(status().isOk());
        UUID salConfermato = UUID.randomUUID();
        doc(admin(tenantA), salConfermato, sal("1", "2026-09-30", "1000", null)).andExpect(status().isOk());

        mvc.perform(get("/api/active-documents").with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].kind").value("sal"));
        UUID nuovo = UUID.randomUUID();
        doc(capocantiere(tenantA), nuovo, sal("2", "2026-10-31", "2000", null)).andExpect(status().isOk());
        doc(capocantiere(tenantA), UUID.randomUUID(), lista(nuovo, "2026-10-31", "300")).andExpect(status().isOk());
        doc(capocantiere(tenantA), UUID.randomUUID(), riserva("R1", "1")).andExpect(status().isForbidden());
        // Una fattura per lui non esiste.
        doc(capocantiere(tenantA), fattura, sal("3", "2026-10-31", "1", null)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/active-documents/" + fattura).with(capocantiere(tenantA)))
                .andExpect(status().isNotFound());
        // Gli incassi li segna la direzione.
        doc(capocantiere(tenantA), nuovo, sal("2", "2026-10-31", "2000", "2026-12-01"))
                .andExpect(status().isForbidden());
        doc(admin(tenantA), nuovo, sal("2", "2026-10-31", "2000", "2026-12-01")).andExpect(status().isOk());
        // Una modifica partita prima dell'incasso non lo cancella in silenzio: 403 (non ha il permesso).
        doc(capocantiere(tenantA), nuovo, sal("2", "2026-10-31", "2500", null)).andExpect(status().isForbidden());
        // Né la situazione né i calcoli.
        mvc.perform(get("/api/site-statements").with(capocantiere(tenantA))).andExpect(status().isForbidden());
        mvc.perform(get("/api/accounting/statement-figures?siteId=" + sito + "&asOf=2026-11-30")
                .with(capocantiere(tenantA))).andExpect(status().isForbidden());
    }

    @Test
    void statementFiguresCountEachRevenueAndCostOnce() throws Exception {
        UUID sal1 = UUID.randomUUID();
        doc(admin(tenantA), sal1, sal("1", "2026-09-30", "100000", null)).andExpect(status().isOk());
        doc(admin(tenantA), UUID.randomUUID(), lista(sal1, "2026-10-05", "5000")).andExpect(status().isOk());
        // Dopo la data: non conta.
        doc(admin(tenantA), UUID.randomUUID(), sal("2", "2026-12-15", "50000", null)).andExpect(status().isOk());
        // Cancellato: non conta.
        UUID cancellato = UUID.randomUUID();
        doc(admin(tenantA), cancellato, sal("3", "2026-08-31", "7777", null)).andExpect(status().isOk());
        mvc.perform(delete("/api/active-documents/" + cancellato).with(admin(tenantA))).andExpect(status().isNoContent());
        // La fattura del SAL non è un ricavo in più.
        doc(admin(tenantA), UUID.randomUUID(), """
                {"siteId":"%s","kind":"invoice","number":"F1","docDate":"2026-10-10","amount":100000}
                """.formatted(sito)).andExpect(status().isOk());
        UUID chiusa = UUID.randomUUID();
        doc(admin(tenantA), chiusa, riserva("R1", "30000")).andExpect(status().isOk());
        doc(admin(tenantA), UUID.randomUUID(), riserva("R2", "12000")).andExpect(status().isOk());
        doc(admin(tenantA), UUID.randomUUID(), accordo("AB1", "2026-11-10", "18000", chiusa))
                .andExpect(status().isOk());
        costo("2025-06-01", "2000");
        costo("2026-11-10", "3000");
        costo("2026-12-20", "999");

        mvc.perform(get("/api/accounting/statement-figures?siteId=" + sito + "&asOf=2026-11-30&years=2025")
                        .with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.a1").value(105000))
                .andExpect(jsonPath("$.a1Rows.length()").value(1))
                .andExpect(jsonPath("$.a1Rows[0].economyLists").value(5000))
                .andExpect(jsonPath("$.a4").value(18000))
                .andExpect(jsonPath("$.openReservesRequested").value(12000))
                .andExpect(jsonPath("$.p1").value(5000))
                .andExpect(jsonPath("$.p1UpToYear['2025']").value(2000))
                .andExpect(jsonPath("$.site.client").value("Comune"))
                .andExpect(jsonPath("$.site.amount").value(1000000));
        // Altra azienda: il cantiere per lei non esiste.
        mvc.perform(get("/api/accounting/statement-figures?siteId=" + sito + "&asOf=2026-11-30")
                .with(admin(tenantB))).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void confirmedStatementKeepsItsNumbersUntilUnlocked() throws Exception {
        doc(admin(tenantA), UUID.randomUUID(), sal("1", "2026-09-30", "100000", null)).andExpect(status().isOk());
        costo("2026-11-10", "3000");
        UUID id = UUID.randomUUID();
        UUID riga = UUID.randomUUID();
        String righe = """
                {"id":"%s","section":"a2","description":"SIL stimato","amount":20000},
                {"id":"%s","section":"p1e2","description":"Ripiegamento","quantityA":2,"days":5,"dailyRate":300,
                 "estimateState":"estimate"}
                """.formatted(riga, UUID.randomUUID());
        situazione(admin(tenantA), id, "draft", righe).andExpect(status().isOk())
                .andExpect(jsonPath("$.rows.length()").value(2))
                .andExpect(jsonPath("$.rows[1].amount").value(3000))
                .andExpect(jsonPath("$.snapshot").doesNotExist());
        situazione(admin(tenantA), id, "draft", righe).andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(0));
        // Il lucchetto spetta a chi ha accounting:approve.
        situazione(senzaLucchetto(tenantA), id, "confirmed", righe).andExpect(status().isForbidden());
        situazione(admin(tenantA), id, "confirmed", righe).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("confirmed"))
                .andExpect(jsonPath("$.snapshot.a1").value(100000))
                .andExpect(jsonPath("$.snapshot.p1").value(3000))
                .andExpect(jsonPath("$.snapshot.p1UpToYear['2025']").value(0));
        // Dopo la conferma arrivano un SAL e un costo con data precedente: la situazione confermata non cambia.
        doc(admin(tenantA), UUID.randomUUID(), sal("2", "2026-10-31", "40000", null)).andExpect(status().isOk());
        costo("2026-11-15", "500");
        mvc.perform(get("/api/site-statements?siteId=" + sito).with(admin(tenantA)))
                .andExpect(jsonPath("$[0].snapshot.a1").value(100000))
                .andExpect(jsonPath("$[0].snapshot.p1").value(3000));
        // Da confermata: 409 a modifiche e cancellazione, il reinvio identico è 200.
        situazione(admin(tenantA), id, "confirmed", righe).andExpect(status().isOk());
        situazione(admin(tenantA), id, "confirmed", "").andExpect(status().isConflict());
        mvc.perform(delete("/api/site-statements/" + id).with(admin(tenantA))).andExpect(status().isConflict());
        situazione(senzaLucchetto(tenantA), id, "draft", righe).andExpect(status().isForbidden());
        // Sblocco: si torna ai numeri dal vivo.
        situazione(admin(tenantA), id, "draft", righe).andExpect(status().isOk())
                .andExpect(jsonPath("$.snapshot").doesNotExist());
        mvc.perform(get("/api/accounting/statement-figures?siteId=" + sito + "&asOf=2026-11-30").with(admin(tenantA)))
                .andExpect(jsonPath("$.a1").value(140000)).andExpect(jsonPath("$.p1").value(3500));
        // Una riga di un'altra situazione non si prende.
        situazione(admin(tenantA), UUID.randomUUID(), "draft", """
                {"id":"%s","section":"a5","description":"Varie","amount":1}
                """.formatted(riga)).andExpect(status().isConflict());
        // Altra azienda.
        mvc.perform(get("/api/site-statements").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        situazione(admin(tenantB), UUID.randomUUID(), "draft", "").andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/site-statements/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        // DELETE ripetuto.
        mvc.perform(delete("/api/site-statements/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/site-statements/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/site-statements").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }
}
