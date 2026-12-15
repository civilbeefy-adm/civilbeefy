package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Dashboard clienti (voce 1.4): costi a mano, indicatori, esportazione, isolamento. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class DashboardApiTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired PiattaformaApiTest.IdentitaFinta identity;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    @org.junit.jupiter.api.BeforeEach
    void setUp() {
        identity.users.clear();
        identity.failCreate = false;
        org.mockito.Mockito.when(archivioContratti.configurato()).thenReturn(true);
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    static String cost(String date, String amount, String category, UUID tenantId) {
        return """
                {"incurredOn":"%s","amountEur":%s,"category":"%s","description":"=cmd;x","tenantId":%s}
                """.formatted(date, amount, category, tenantId == null ? "null" : "\"" + tenantId + "\"");
    }

    long countAsPlatform(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    UUID newCompany() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(PiattaformaApiTest.newTenantJson(id, "az-" + id.toString().substring(0, 8), 5)))
                .andExpect(status().isCreated());
        return id;
    }

    @Test
    void companiesAndAnonymousCannotUseTheEndpoints() throws Exception {
        mvc.perform(get("/api/platform/dashboard")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/platform/costs").with(JwtDiTest.user(UUID.randomUUID(), "admin")))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(JwtDiTest.user(UUID.randomUUID(), "admin"))
                        .contentType(MediaType.APPLICATION_JSON).content(cost("2026-03-01", "10", "server", null)))
                .andExpect(status().isForbidden());
    }

    @Test
    void aCompanyDoesNotSeeTheCostsTable() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/platform/costs/" + id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2026-03-01", "10", "server", null))).andExpect(status().isOk());
        assertThat(countAsPlatform("select count(*) from platform_costs where id = ?", id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from platform_costs", Long.class)).isZero();
    }

    @Test
    void saveIsIdempotentAndDeleteCanBeRepeated() throws Exception {
        UUID id = UUID.randomUUID();
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/platform/costs/" + id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                    .content(cost("2026-03-01", "10.50", "server", null))).andExpect(status().isOk());
        }
        assertThat(countAsPlatform("select count(*) from platform_costs where id = ?", id)).isEqualTo(1);
        for (int i = 0; i < 2; i++) {
            mvc.perform(delete("/api/platform/costs/" + id).with(admin())).andExpect(status().isNoContent());
        }
        assertThat(countAsPlatform("select count(*) from platform_costs where id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from platform_audit where action = 'cost.delete'"
                + " and details->>'costId' = ?", id.toString())).isEqualTo(1);
    }

    @Test
    void invalidCostsAreRejected() throws Exception {
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(cost("2026-03-01", "0", "server", null)))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(cost("2026-03-01", "5", "server", UUID.randomUUID())))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/platform/dashboard?period=week").with(admin())).andExpect(status().isBadRequest());
        mvc.perform(get("/api/platform/dashboard?period=month&n=13").with(admin())).andExpect(status().isBadRequest());
        // Anno fuori intervallo e importi che non stanno in NUMERIC(12,2): 400, mai 500.
        mvc.perform(get("/api/platform/dashboard?period=year&year=999999999").with(admin()))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(cost("2026-03-01", "12345678901", "server", null)))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(cost("2026-03-01", "1.234", "server", null)))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(cost("+999999-01-01", "5", "server", null)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void permanentlyDeletingACompanyKeepsItsCostsAsGeneralOnes() throws Exception {
        UUID company = newCompany();
        UUID costId = UUID.randomUUID();
        mvc.perform(put("/api/platform/costs/" + costId).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2033-04-01", "80", "server", company))).andExpect(status().isOk());
        mvc.perform(put("/api/platform/tenants/{id}", company).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}")).andExpect(status().isOk());
        mvc.perform(delete("/api/platform/tenants/{id}", company).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmName\":\"Rossi S.r.l.\"}")).andExpect(status().isNoContent());
        assertThat(countAsPlatform("select count(*) from platform_costs where id = ? and tenant_id is null", costId))
                .isEqualTo(1);
        mvc.perform(get("/api/platform/dashboard?period=year&year=2033").with(admin()))
                .andExpect(jsonPath("$.costs.current").value(80))
                .andExpect(jsonPath("$.generalCosts").value(80));
    }

    @Test
    void aCompanyArchivedTwiceCountsAsLostOnce() throws Exception {
        UUID company = newCompany();
        for (String s : new String[] {"archived", "active", "archived"}) {
            mvc.perform(put("/api/platform/tenants/{id}", company).with(admin()).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"Rossi S.r.l.\",\"status\":\"" + s + "\"}")).andExpect(status().isOk());
        }
        int year = java.time.LocalDate.now().getYear();
        long before = countAsPlatform("select count(distinct tenant_id) from platform_audit where action = 'tenant.archive'");
        mvc.perform(get("/api/platform/dashboard?period=year&year=" + year).with(admin()))
                .andExpect(jsonPath("$.lostClients.current").value(before));
    }

    @Test
    void dashboardAggregatesCostsAndComparesWithPreviousYear() throws Exception {
        UUID company = newCompany();
        // Anno 2031 (nessun altro test lo usa): costo generale e attribuito, più uno dell'anno prima.
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2031-03-10", "100", "server", null))).andExpect(status().isOk());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2031-03-20", "50.25", "ai", company))).andExpect(status().isOk());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2030-03-05", "40", "server", null))).andExpect(status().isOk());

        mvc.perform(get("/api/platform/dashboard?period=month&year=2031&n=3").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.costs.current").value(150.25))
                .andExpect(jsonPath("$.costs.previous").value(40))
                .andExpect(jsonPath("$.generalCosts").value(100))
                .andExpect(jsonPath("$.attributedCosts").value(50.25))
                .andExpect(jsonPath("$.costsByCategory.server").value(100))
                .andExpect(jsonPath("$.costsByMonth[0].month").value("2031-03"))
                .andExpect(jsonPath("$.clients[?(@.tenantId=='" + company + "')].attributedCosts").value(50.25))
                .andExpect(jsonPath("$.clients[?(@.tenantId=='" + company + "')].maxUsers").value(5));
        mvc.perform(get("/api/platform/dashboard?period=year&year=2031").with(admin()))
                .andExpect(jsonPath("$.costsByMonth.length()").value(12))
                .andExpect(jsonPath("$.costs.current").value(150.25));
    }

    @Test
    void csvExportNeutralisesFormulasAndIsAudited() throws Exception {
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2032-05-02", "12", "server", null))).andExpect(status().isOk());
        String body = mvc.perform(get("/api/platform/dashboard/export/costs.csv?period=year&year=2032").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        assertThat(body).contains("2032-05-02;12,00;server;\"'=cmd;x\"");
        mvc.perform(get("/api/platform/dashboard/export/clients.csv").with(admin())).andExpect(status().isOk());
        assertThat(countAsPlatform("select count(*) from platform_audit where action like 'export.%'"))
                .isGreaterThanOrEqualTo(2);
    }

    @Test
    void dashboardReadsRevenuesOverduePaymentsAndContracts() throws Exception {
        UUID company = newCompany();
        String base = "/api/platform/tenants/" + company + "/economics";
        java.time.LocalDate today = EconomiaApiTest.oggi();
        // Quota di oggi: 10 € × 5 utenti della licenza, senza sconto.
        mvc.perform(put(base + "/pricing/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(EconomiaApiTest.pricing(EconomiaApiTest.thisMonth(), "10", 0, "0"))).andExpect(status().isOk());
        // Anno 2034 (nessun altro test lo usa): 100 netti attesi, 122 lordi incassati (= 100 netti), 30 di costi.
        UUID due = UUID.randomUUID();
        mvc.perform(put(base + "/dues/" + due).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(EconomiaApiTest.due(java.time.LocalDate.of(2034, 3, 1), java.time.LocalDate.of(2034, 3, 5), "100")))
                .andExpect(status().isOk());
        mvc.perform(put(base + "/dues/" + due + "/receipts/" + UUID.randomUUID()).with(admin())
                .contentType(MediaType.APPLICATION_JSON)
                .content(EconomiaApiTest.receipt(java.time.LocalDate.of(2034, 3, 10), "122"))).andExpect(status().isOk());
        mvc.perform(put("/api/platform/costs/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(cost("2034-03-15", "30", "server", company))).andExpect(status().isOk());
        // Una scadenza del 2025 mai pagata: in ritardo per 12,20 lordi.
        mvc.perform(put(base + "/dues/" + UUID.randomUUID()).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(EconomiaApiTest.due(java.time.LocalDate.of(2025, 1, 1), java.time.LocalDate.of(2025, 1, 5), "10")))
                .andExpect(status().isOk());
        java.time.LocalDate endsOn = today.plusDays(30);
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", company, UUID.randomUUID()).with(admin())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Contratto quadro\",\"signedOn\":\"%s\",\"endsOn\":\"%s\"}"
                        .formatted(today, endsOn))).andExpect(status().is2xxSuccessful());

        String row = "$.clients[?(@.tenantId=='" + company + "')]";
        mvc.perform(get("/api/platform/dashboard?period=month&year=2034&n=3").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expectedRevenue.current").value(100))
                .andExpect(jsonPath("$.collectedRevenue.current").value(100))
                .andExpect(jsonPath("$.margin.current").value(70))
                .andExpect(jsonPath("$.costsByMonth[0].collected").value(100))
                .andExpect(jsonPath("$.costsByMonth[0].expected").value(100))
                .andExpect(jsonPath(row + ".monthlyFee").value(50.0))
                .andExpect(jsonPath(row + ".collected").value(100.0))
                .andExpect(jsonPath(row + ".margin").value(70.0))
                .andExpect(jsonPath(row + ".overdue").value(12.2))
                .andExpect(jsonPath(row + ".contractEndsOn").value(endsOn.toString()))
                .andExpect(jsonPath("$.overduePayments[?(@.tenantId=='" + company + "')].oldestDueOn").value("2025-01-05"))
                .andExpect(jsonPath("$.expiringContracts[?(@.tenantId=='" + company + "')].title")
                        .value("Contratto quadro"));
        String csv = mvc.perform(get("/api/platform/dashboard/export/clients.csv?period=month&year=2034&n=3").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse()
                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        assertThat(csv).contains(";50,00;100,00;12,20;30,00;70,00");
    }
}
