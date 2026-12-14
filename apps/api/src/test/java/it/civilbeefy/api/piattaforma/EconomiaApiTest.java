package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.contains;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Condizioni economiche e pagamenti (voce 1.5a): RLS riservata alla piattaforma, solo amministratori, storico
 * immutabile, generazione idempotente con mesi gratuiti e sconto, incassi multipli con eccesso rifiutato e storno,
 * riepilogo per la dashboard, storico conservato dopo l'eliminazione dell'azienda.
 */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class EconomiaApiTest extends TestIntegrazioneBase {

    static final List<String> TABELLE = List.of("tenant_pricing", "tenant_payment_dues", "tenant_payment_receipts",
            "tenant_billing_state", "tenant_economic_holders");

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean ArchivioAllegati archivioAllegati;
    @MockitoBean ArchivioContratti archivioContratti;

    @BeforeEach
    void setUp() {
        identity.users.clear();
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    UUID newCompany(int maxUsers) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(id, "ec-" + id.toString().substring(0, 8), maxUsers)))
                .andExpect(status().isCreated());
        return id;
    }

    static String base(UUID t) {
        return "/api/platform/tenants/" + t + "/economics";
    }

    MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder b, String body) {
        return b.with(admin()).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    static String pricing(LocalDate from, String fee, int free, String discount) {
        return """
                {"validFrom":"%s","unitFee":%s,"vatRate":22,"discountPercent":%s,"freeMonths":%d,"dueDay":5,"salePrice":1000}
                """.formatted(from, fee, discount, free);
    }

    static String due(LocalDate month, LocalDate dueOn, String net) {
        return """
                {"periodMonth":"%s","dueOn":"%s","usersBilled":3,"amountNet":%s,"vatRate":22}
                """.formatted(month, dueOn, net);
    }

    static String receipt(LocalDate on, String amount) {
        return "{\"receivedOn\":\"%s\",\"amount\":%s,\"method\":\"transfer\",\"invoiceRef\":\"FT-1\"}".formatted(on, amount);
    }

    long countAsPlatform(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    /** Stesso fuso del servizio: altrimenti, vicino a mezzanotte, le date dei test e del servizio divergono. */
    static LocalDate oggi() {
        return LocalDate.now(java.time.ZoneId.of("Europe/Rome"));
    }

    static LocalDate thisMonth() {
        return oggi().withDayOfMonth(1);
    }

    UUID putDue(UUID t, LocalDate month, LocalDate dueOn, String net) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(json(put(base(t) + "/dues/" + id), due(month, dueOn, net))).andExpect(status().isOk());
        return id;
    }

    @Test
    void aCompanyDoesNotSeeTheEconomicTables() throws Exception {
        UUID id = newCompany(3);
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "10", 0, "0")))
                .andExpect(status().isOk());
        putDue(id, thisMonth(), thisMonth().plusDays(20), "100");
        assertThat(countAsPlatform("select count(*) from tenant_pricing where tenant_id = ?", id)).isEqualTo(1);
        UUID other = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID tenant : List.of(id, other)) {
            for (String table : TABELLE) {
                Long n = ContestoTenant.callAs(tenant, () -> jdbc.queryForObject("select count(*) from " + table, Long.class));
                assertThat(n).as(table).isZero();
            }
        }
    }

    @Test
    void onlyAPlatformAdministratorReachesTheEndpoints() throws Exception {
        UUID id = newCompany(3);
        UUID x = UUID.randomUUID();
        UUID employeeTenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        List<MockHttpServletRequestBuilder> requests = List.of(get(base(id)),
                put(base(id) + "/pricing/" + x).contentType(MediaType.APPLICATION_JSON).content(pricing(thisMonth(), "1", 0, "0")),
                put(base(id) + "/dues/" + x).contentType(MediaType.APPLICATION_JSON).content(due(thisMonth(), thisMonth(), "1")),
                put(base(id) + "/dues/" + x + "/receipts/" + x).contentType(MediaType.APPLICATION_JSON)
                        .content(receipt(thisMonth(), "1")),
                put(base(id) + "/billing").contentType(MediaType.APPLICATION_JSON).content("{\"autoSuspendDays\":10}"),
                post("/api/platform/economics/generate"), get("/api/platform/economics/summary"),
                get("/api/platform/economics/dues"));
        for (var req : requests) {
            mvc.perform(req).andExpect(status().isUnauthorized());
        }
        // Token di un dipendente (anche amministratore dell'azienda): rifiutato.
        mvc.perform(get(base(id)).with(JwtDiTest.user(employeeTenant, "admin"))).andExpect(status().isForbidden());
        mvc.perform(get(base(id)).with(JwtDiTest.user(id, "admin"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/platform/economics/summary").with(JwtDiTest.user(id, "admin"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/platform/economics/dues").with(JwtDiTest.user(id, "admin"))).andExpect(status().isForbidden());
    }

    @Test
    void paymentsPageListsDuesOfAllCompaniesAndTheCompanyListShowsTheDelay() throws Exception {
        UUID id = newCompany(3);
        LocalDate month = thisMonth().minusMonths(1);
        UUID late = putDue(id, month, oggi().minusDays(6), "100");
        putDue(id, thisMonth(), oggi().plusDays(3), "50");
        String name = "ec-" + id.toString().substring(0, 8);
        // Senza mese: solo le scadenze con un residuo; con lo stato, solo quelle in ritardo.
        mvc.perform(get("/api/platform/economics/dues").param("state", "overdue").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.tenantId == '%s')].due.id".formatted(id), contains(late.toString())))
                .andExpect(jsonPath("$[?(@.tenantId == '%s')].due.daysOverdue".formatted(id), contains(6)))
                .andExpect(jsonPath("$[?(@.tenantId == '%s')].tenantStatus".formatted(id), contains("active")));
        mvc.perform(get("/api/platform/economics/dues").param("month", month.toString().substring(0, 7)).with(admin()))
                .andExpect(jsonPath("$[?(@.tenantId == '%s')].due.periodMonth".formatted(id), contains(month.toString())));
        mvc.perform(get("/api/platform/economics/dues").param("month", "2026-13").with(admin()))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/platform/economics/dues").param("state", "boh").with(admin()))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/platform/tenants").param("q", name).with(admin()))
                .andExpect(jsonPath("$.content[0].overdueDays").value(6));
        // Incassata per intero: esce dall'elenco delle aperte e l'azienda torna in regola.
        mvc.perform(json(put(base(id) + "/dues/" + late + "/receipts/" + UUID.randomUUID()), receipt(oggi(), "122")))
                .andExpect(status().isOk());
        mvc.perform(get("/api/platform/economics/dues").with(admin()))
                .andExpect(jsonPath("$[?(@.due.id == '%s')]".formatted(late)).isEmpty());
        mvc.perform(get("/api/platform/tenants").param("q", name).with(admin()))
                .andExpect(jsonPath("$.content[0].overdueDays").isEmpty());
    }

    @Test
    void pricingIsAnImmutableHistory() throws Exception {
        UUID id = newCompany(3);
        UUID p1 = UUID.randomUUID();
        LocalDate from = thisMonth().minusMonths(6);
        mvc.perform(json(put(base(id) + "/pricing/" + p1), pricing(from, "10", 0, "0"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.current.unitFee").value(10.0)).andExpect(jsonPath("$.current.vatRate").value(22.0))
                .andExpect(jsonPath("$.usersPurchased").value(3));
        // Ripetuta con gli stessi dati: nessun duplicato. Con altri dati: conflitto, nulla cambia.
        mvc.perform(json(put(base(id) + "/pricing/" + p1), pricing(from, "10", 0, "0"))).andExpect(status().isOk());
        mvc.perform(json(put(base(id) + "/pricing/" + p1), pricing(from, "11", 0, "0"))).andExpect(status().isConflict());
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(from, "12", 0, "0")))
                .andExpect(status().isConflict());
        assertThat(countAsPlatform("select count(*) from tenant_pricing where tenant_id = ?", id)).isEqualTo(1);
        // Una variazione è una nuova riga con la sua decorrenza; la vigente è quella più recente già iniziata.
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth().minusMonths(1), "12", 0, "0")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.current.unitFee").value(12.0))
                .andExpect(jsonPath("$.pricing.length()").value(2));
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth().plusMonths(3), "15", 0, "0")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.current.unitFee").value(12.0));
        // Validazione.
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "-1", 0, "0")))
                .andExpect(status().isBadRequest());
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "1", 0, "101")))
                .andExpect(status().isBadRequest());
        mvc.perform(json(put(base(UUID.randomUUID()) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "1", 0, "0")))
                .andExpect(status().isNotFound());
        // Anche il database rifiuta modifiche e cancellazioni.
        assertThatThrownBy(() -> ContestoWorker.callAs("platform-admin",
                () -> jdbc.update("update tenant_pricing set unit_fee = 1 where id = ?", p1))).hasMessageContaining("registro");
        assertThatThrownBy(() -> ContestoWorker.callAs("platform-admin",
                () -> jdbc.update("delete from tenant_pricing where id = ?", p1))).hasMessageContaining("registro");
    }

    @Test
    void generationIsIdempotentAndAppliesDiscountAndFreeMonths() throws Exception {
        UUID paying = newCompany(3);
        UUID free = newCompany(3);
        UUID noPricing = newCompany(3);
        mvc.perform(json(put(base(paying) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth().minusMonths(2), "10", 1, "10")))
                .andExpect(status().isOk());
        mvc.perform(json(put(base(free) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "10", 2, "0")))
                .andExpect(status().isOk());
        mvc.perform(post("/api/platform/economics/generate").with(admin())).andExpect(status().isOk());
        mvc.perform(post("/api/platform/economics/generate").with(admin())).andExpect(status().isOk())
                .andExpect(jsonPath("$.created").value(0));
        // 10 € × 3 utenti, −10%: 27,00 netti, 32,94 lordi; scadenza il giorno 5.
        mvc.perform(get(base(paying)).with(admin())).andExpect(status().isOk())
                .andExpect(jsonPath("$.dues.length()").value(1))
                .andExpect(jsonPath("$.dues[0].amountNet").value(27.0)).andExpect(jsonPath("$.dues[0].amountGross").value(32.94))
                .andExpect(jsonPath("$.dues[0].usersBilled").value(3)).andExpect(jsonPath("$.dues[0].generated").value(true))
                .andExpect(jsonPath("$.dues[0].dueOn").value(thisMonth().withDayOfMonth(5).toString()));
        // Primo mese gratuito: importo 0 e stato «gratuita».
        mvc.perform(get(base(free)).with(admin())).andExpect(jsonPath("$.dues[0].amountNet").value(0.0))
                .andExpect(jsonPath("$.dues[0].state").value("free"));
        mvc.perform(get(base(noPricing)).with(admin())).andExpect(jsonPath("$.dues.length()").value(0));
        // L'importo è congelato: una nuova tariffa non riscrive la scadenza già generata.
        mvc.perform(json(put(base(paying) + "/pricing/" + UUID.randomUUID()), pricing(thisMonth(), "99", 0, "0")))
                .andExpect(jsonPath("$.dues[0].amountNet").value(27.0));
    }

    @Test
    void multipleReceiptsExcessIsRejectedAndReversalsRestoreTheBalance() throws Exception {
        UUID id = newCompany(3);
        LocalDate month = thisMonth().plusMonths(1);
        UUID due = putDue(id, month, oggi().plusDays(10), "100");   // lordo 122,00
        mvc.perform(get(base(id)).with(admin())).andExpect(jsonPath("$.dues[0].state").value("to_collect"))
                .andExpect(jsonPath("$.summary.toCollect").value(122.0));
        UUID r1 = UUID.randomUUID();
        UUID r2 = UUID.randomUUID();
        String path = base(id) + "/dues/" + due + "/receipts/";
        mvc.perform(json(put(path + r1), receipt(oggi(), "50"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.dues[0].state").value("partial")).andExpect(jsonPath("$.dues[0].balance").value(72.0));
        // Ripetuto: nessun duplicato; stesso id con altri dati: conflitto.
        mvc.perform(json(put(path + r1), receipt(oggi(), "50"))).andExpect(status().isOk());
        mvc.perform(json(put(path + r1), receipt(oggi(), "51"))).andExpect(status().isConflict());
        assertThat(countAsPlatform("select count(*) from tenant_payment_receipts where due_id = ?", due)).isEqualTo(1);
        // Un eccesso è rifiutato; il saldo esatto chiude la scadenza.
        mvc.perform(json(put(path + UUID.randomUUID()), receipt(oggi(), "72.01"))).andExpect(status().isConflict());
        mvc.perform(json(put(path + r2), receipt(oggi(), "72"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.dues[0].state").value("paid")).andExpect(jsonPath("$.dues[0].receipts.length()").value(2));
        mvc.perform(json(put(path + UUID.randomUUID()), receipt(oggi(), "0"))).andExpect(status().isBadRequest());
        // Né l'importo si abbassa sotto l'incassato, né si annulla una scadenza con incassi.
        mvc.perform(json(put(base(id) + "/dues/" + due), due(month, oggi().plusDays(10), "50")))
                .andExpect(status().isConflict());
        mvc.perform(json(put(base(id) + "/dues/" + due), """
                {"periodMonth":"%s","dueOn":"%s","usersBilled":3,"amountNet":100,"vatRate":22,"status":"cancelled"}
                """.formatted(month, oggi().plusDays(10)))).andExpect(status().isConflict());
        // Storno: serve il motivo, annulla per intero, una volta sola, e non si storna uno storno.
        UUID s = UUID.randomUUID();
        String rev = path + r2 + "/reversal/";
        mvc.perform(json(put(rev + s), "{\"receivedOn\":\"%s\"}".formatted(oggi()))).andExpect(status().isBadRequest());
        String reason = "{\"receivedOn\":\"%s\",\"notes\":\"Bonifico respinto\"}".formatted(oggi());
        mvc.perform(json(put(rev + s), reason)).andExpect(status().isOk())
                .andExpect(jsonPath("$.dues[0].state").value("partial")).andExpect(jsonPath("$.dues[0].balance").value(72.0));
        mvc.perform(json(put(rev + s), reason)).andExpect(status().isOk());
        mvc.perform(json(put(rev + UUID.randomUUID()), reason)).andExpect(status().isConflict());
        mvc.perform(json(put(path + s + "/reversal/" + UUID.randomUUID()), reason)).andExpect(status().isConflict());
        mvc.perform(json(put(path + UUID.randomUUID() + "/reversal/" + UUID.randomUUID()), reason))
                .andExpect(status().isNotFound());
        assertThat(countAsPlatform("select count(*) from tenant_payment_receipts where due_id = ?", due)).isEqualTo(3);
        assertThatThrownBy(() -> ContestoWorker.callAs("platform-admin",
                () -> jdbc.update("delete from tenant_payment_receipts where id = ?", r1))).hasMessageContaining("registro");
        // Una scadenza di un'altra azienda non si tocca.
        UUID other = newCompany(1);
        mvc.perform(json(put(base(other) + "/dues/" + due + "/receipts/" + UUID.randomUUID()), receipt(oggi(), "1")))
                .andExpect(status().isNotFound());
        // Registro: chi, quando, azienda, importo (mai altri dati).
        assertThat(countAsPlatform("select count(*) from platform_audit where tenant_id = ? and action in ('receipt.create', 'receipt.reverse')", id))
                .isEqualTo(3);
    }

    @Test
    void lateDuesAreComputedNotStoredAndCancelledOnesAreIgnored() throws Exception {
        UUID id = newCompany(3);
        LocalDate month = thisMonth().minusMonths(1);
        UUID late = putDue(id, month, oggi().minusDays(4), "100");
        mvc.perform(get(base(id)).with(admin())).andExpect(jsonPath("$.dues[0].state").value("overdue"))
                .andExpect(jsonPath("$.dues[0].daysOverdue").value(4)).andExpect(jsonPath("$.summary.overdue").value(122.0));
        // Stesso mese: una sola scadenza.
        mvc.perform(json(put(base(id) + "/dues/" + UUID.randomUUID()), due(month, oggi(), "1")))
                .andExpect(status().isConflict());
        // Correzione a mano (importo) e annullamento, con registro.
        mvc.perform(json(put(base(id) + "/dues/" + late), due(month, oggi().minusDays(4), "80")))
                .andExpect(jsonPath("$.dues[0].amountGross").value(97.6));
        mvc.perform(json(put(base(id) + "/dues/" + late), """
                {"periodMonth":"%s","dueOn":"%s","usersBilled":3,"amountNet":80,"vatRate":22,"status":"cancelled"}
                """.formatted(month, oggi().minusDays(4)))).andExpect(status().isOk())
                .andExpect(jsonPath("$.dues[0].state").value("cancelled")).andExpect(jsonPath("$.summary.overdue").value(0.0));
        mvc.perform(json(put(base(id) + "/dues/" + late + "/receipts/" + UUID.randomUUID()), receipt(oggi(), "1")))
                .andExpect(status().isConflict());
        mvc.perform(json(put(base(id) + "/dues/" + UUID.randomUUID()), due(month.plusDays(1), oggi(), "1")))
                .andExpect(status().isBadRequest());
        mvc.perform(json(put(base(id) + "/billing"), "{\"autoSuspendDays\":45}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.billing.autoSuspendDays").value(45));
        mvc.perform(json(put(base(id) + "/billing"), "{\"autoSuspendDays\":0}")).andExpect(status().isBadRequest());
        mvc.perform(json(put(base(id) + "/billing"), "{}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.billing.autoSuspendDays").isEmpty());
    }

    @Test
    void summaryForTheDashboardAndHistoryKeptAfterPermanentDeletion() throws Exception {
        UUID id = newCompany(3);
        LocalDate month = thisMonth().minusMonths(1);
        UUID due = putDue(id, month, oggi().minusDays(2), "100");
        mvc.perform(json(put(base(id) + "/dues/" + due + "/receipts/" + UUID.randomUUID()), receipt(oggi(), "22")))
                .andExpect(status().isOk());
        mvc.perform(json(put(base(id) + "/pricing/" + UUID.randomUUID()), pricing(month, "10", 0, "0"))).andExpect(status().isOk());
        String row = "$.months[?(@.month=='%s')].tenants[?(@.tenantId=='%s')]".formatted(month.toString().substring(0, 7), id);
        for (int i = 0; i < 2; i++) {
            mvc.perform(get("/api/platform/economics/summary").param("from", month.toString().substring(0, 7))
                            .param("to", thisMonth().toString().substring(0, 7)).with(admin())).andExpect(status().isOk())
                    .andExpect(jsonPath(row + ".expectedNet").value(contains(100.0)))
                    .andExpect(jsonPath(row + ".expectedGross").value(contains(122.0)))
                    .andExpect(jsonPath(row + ".overdueCount").value(contains(1)))
                    .andExpect(jsonPath(row + ".overdueGross").value(contains(100.0)))
                    .andExpect(jsonPath(row + ".tenantName").value(contains("Rossi S.r.l.")))
                    .andExpect(jsonPath("$.activeClients").isNumber());
            if (i == 0) {
                // Archiviata ed eliminata per sempre: lo storico economico resta, con ragione sociale e P.IVA.
                mvc.perform(json(put("/api/platform/tenants/" + id), "{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}"))
                        .andExpect(status().isOk());
                mvc.perform(json(delete("/api/platform/tenants/" + id), "{\"confirmName\":\"Rossi S.r.l.\"}"))
                        .andExpect(status().isNoContent());
            }
        }
        assertThat(countAsPlatform("select count(*) from tenants where id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_payment_dues where tenant_id = ?", id)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from tenant_payment_receipts where tenant_id = ?", id)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from tenant_pricing where tenant_id = ?", id)).isEqualTo(1);
        ContestoWorker.callAs("platform-admin", () -> {
            var holder = jdbc.queryForMap("select * from tenant_economic_holders where tenant_id = ?", id);
            assertThat(holder).containsEntry("name", "Rossi S.r.l.").containsKey("vat_number").containsKey("deleted_at");
            assertThat(holder.get("vat_number")).isNotNull();
            return null;
        });
        mvc.perform(get(base(id)).with(admin())).andExpect(status().isNotFound());
        mvc.perform(get("/api/platform/economics/summary").param("from", "2026-13").with(admin()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void editingADueWithoutStatusKeepsItCancelled() throws Exception {
        UUID id = newCompany(3);
        LocalDate month = thisMonth().minusMonths(1);
        UUID due = putDue(id, month, oggi().minusDays(4), "80");
        mvc.perform(json(put(base(id) + "/dues/" + due), """
                {"periodMonth":"%s","dueOn":"%s","usersBilled":3,"amountNet":80,"vatRate":22,"status":"cancelled"}
                """.formatted(month, oggi()))).andExpect(status().isOk());
        mvc.perform(json(put(base(id) + "/dues/" + due), due(month, oggi(), "80").replace("}", ",\"notes\":\"x\"}")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.dues[0].state").value("cancelled"));
    }

    @Test
    void anActiveCompanyWithoutEconomicDataLeavesNoHolderAfterDeletion() throws Exception {
        UUID id = newCompany(3);
        mvc.perform(json(put(base(id) + "/billing"), "{\"autoSuspendDays\":10}")).andExpect(status().isOk());
        mvc.perform(json(put("/api/platform/tenants/" + id), "{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}"))
                .andExpect(status().isOk());
        mvc.perform(json(delete("/api/platform/tenants/" + id), "{\"confirmName\":\"Rossi S.r.l.\"}"))
                .andExpect(status().isNoContent());
        assertThat(countAsPlatform("select count(*) from tenant_economic_holders where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_billing_state where tenant_id = ?", id)).isZero();
    }
}
