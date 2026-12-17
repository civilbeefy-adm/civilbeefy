package it.civilbeefy.api.osservabilita;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaProperties;
import it.civilbeefy.api.piattaforma.PiattaformaSicurezzaConfig;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Errori della console (voce 1.6): raccolta, privacy, RLS, API di lettura e pulizia a 30 giorni. */
@AutoConfigureMockMvc
@Import(RegistroErroriApiTest.RottaDiProva.class)
class RegistroErroriApiTest extends TestIntegrazioneBase {

    static final String ISSUER = "http://localhost:0/realms/piattaforma";
    private static final Logger APP = LoggerFactory.getLogger("it.civilbeefy.api.prova.Servizio");

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ScrittoreErrori scrittore;
    @Autowired PiattaformaProperties properties;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;
    @MockitoBean AmministrazioneIdentita identity;

    @TestConfiguration
    @RestController
    static class RottaDiProva {
        @GetMapping("/api/prova-errore")
        String boom() {
            throw new IllegalStateException("dato personale mario.rossi@example.com");
        }
    }

    @BeforeEach
    void setUp() {
        RegistroErroriAppender.azzera();
        // Aspetta lo svuotamento pianificato in corso (ad esempio l'avviso di avvio di ControlloTitolariAvvio),
        // altrimenti le sue righe arrivano dopo la DELETE.
        scrittore.svuota();
        ContestoWorker.callAs(ScrittoreErrori.WORKER, () -> jdbc.update("DELETE FROM platform_errors"));
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    List<Map<String, Object>> rows() {
        return ContestoWorker.callAs("platform-admin",
                () -> jdbc.queryForList("SELECT * FROM platform_errors ORDER BY occurred_at"));
    }

    void insert(Instant at, String level, String fingerprint, UUID tenantId, String requestId) {
        ContestoWorker.callAs(ScrittoreErrori.WORKER, () -> jdbc.update("""
                INSERT INTO platform_errors (id, occurred_at, level, logger, message_template, exception_class,
                                             stack_trace, fingerprint, tenant_id, request_id)
                VALUES (?, ?, ?, 'l', 'modello {}', 'java.lang.X', 'java.lang.X\n\tat a.B.c(B.java:1)', ?, ?, ?)
                """, UuidV7.next(), Timestamp.from(at), level, fingerprint, tenantId, requestId));
    }

    @Test
    void companiesAndAnonymousCannotReadAndTheTableIsInvisibleToThem() throws Exception {
        UUID tenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        insert(Instant.now(), "ERROR", "fp1", tenant, "r1");

        mvc.perform(get("/api/platform/errors")).andExpect(status().isUnauthorized());
        // In produzione un token dei dipendenti ha l'issuer sbagliato e riceve 401; qui il JWT è simulato.
        mvc.perform(get("/api/platform/errors").with(JwtDiTest.user(tenant, "admin")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/platform/errors/fp1").with(JwtDiTest.user(tenant, "admin")))
                .andExpect(status().isForbidden());

        Long visible = ContestoTenant.callAs(tenant,
                () -> jdbc.queryForObject("SELECT count(*) FROM platform_errors", Long.class));
        assertThat(visible).isZero();
        assertThatThrownBy(() -> ContestoTenant.runAs(tenant, () -> jdbc.update("""
                INSERT INTO platform_errors (id, occurred_at, level, logger, message_template, fingerprint)
                VALUES (?, now(), 'ERROR', 'l', 'm', 'f')""", UUID.randomUUID())))
                .rootCause().hasMessageContaining("row-level security");
    }

    @Test
    void warnAndErrorAreSavedWithoutValuesOrExceptionMessages() {
        APP.info("Questo non va salvato");
        APP.warn("Importo {} rifiutato per {}", "valore-segreto-123", "mario.rossi@example.com");
        APP.error("Errore con eccezione", new IllegalStateException("violazione per mario.rossi@example.com"));
        scrittore.svuota();

        List<Map<String, Object>> rows = rows();
        assertThat(rows).hasSize(2);
        assertThat(rows).extracting(r -> r.get("level")).containsExactly("WARN", "ERROR");
        assertThat(rows.get(0).get("message_template")).isEqualTo("Importo {} rifiutato per {}");
        assertThat(rows.toString()).doesNotContain("valore-segreto-123", "mario.rossi", "violazione per");
        assertThat((String) rows.get(1).get("stack_trace")).contains("java.lang.IllegalStateException");
        assertThat(rows.get(1).get("exception_class")).isEqualTo("java.lang.IllegalStateException");
    }

    @Test
    void anUnhandledExceptionIsSavedOnceWithRequestIdAndTenant() {
        UUID tenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);

        Throwable thrown = org.junit.jupiter.api.Assertions.assertThrows(Exception.class, () -> mvc.perform(
                get("/api/prova-errore").header("X-Request-Id", "richiesta-42").with(JwtDiTest.user(tenant, "admin"))));
        // Tomcat registra la stessa eccezione dopo il filtro, a contesto già tolto: non deve contare di nuovo.
        LoggerFactory.getLogger("org.apache.catalina.core.StandardWrapperValve").error("Servlet.service() threw", thrown);
        scrittore.svuota();

        // Altri WARN di Spring (es. MockMvc) possono finire in tabella: si guarda solo questa richiesta.
        List<Map<String, Object>> rows = rows().stream().filter(r -> "richiesta-42".equals(r.get("request_id"))).toList();
        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).get("tenant_id")).isEqualTo(tenant);
        assertThat(rows.get(0).get("level")).isEqualTo("ERROR");
        assertThat(rows.get(0).toString()).doesNotContain("mario.rossi");
    }

    @Test
    void theApiGroupsByFingerprintAndFilters() throws Exception {
        UUID t1 = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        UUID t2 = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        Instant now = Instant.now();
        insert(now.minusSeconds(30), "ERROR", "fp-a", t1, "req-1");
        insert(now.minusSeconds(20), "WARN", "fp-a", t2, "req-2");
        insert(now.minusSeconds(10), "WARN", "fp-b", null, null);

        mvc.perform(get("/api/platform/errors").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].fingerprint").value("fp-b"))
                .andExpect(jsonPath("$.content[1].fingerprint").value("fp-a"))
                .andExpect(jsonPath("$.content[1].count").value(2))
                .andExpect(jsonPath("$.content[1].tenantCount").value(2))
                .andExpect(jsonPath("$.content[1].level").value("ERROR"));
        mvc.perform(get("/api/platform/errors").param("level", "ERROR").with(admin()))
                .andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get("/api/platform/errors").param("tenantId", t2.toString()).with(admin()))
                .andExpect(jsonPath("$.content[0].count").value(1));
        mvc.perform(get("/api/platform/errors").param("requestId", "req-1").with(admin()))
                .andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get("/api/platform/errors").param("from", "2000-01-01").param("to", "2000-01-02").with(admin()))
                .andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/platform/errors").param("level", "INFO").with(admin()))
                .andExpect(status().isBadRequest());

        mvc.perform(get("/api/platform/errors/fp-a").with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.group.count").value(2))
                .andExpect(jsonPath("$.stackTrace").value(org.hamcrest.Matchers.containsString("java.lang.X")))
                .andExpect(jsonPath("$.occurrences.totalElements").value(2))
                .andExpect(jsonPath("$.occurrences.content[0].tenantId").value(t2.toString()))
                .andExpect(jsonPath("$.occurrences.content[0].tenantName").value("Tenant base"));
        mvc.perform(get("/api/platform/errors/inesistente").with(admin())).andExpect(status().isNotFound());
    }

    @Test
    void cleanupRemovesRowsOlderThan30DaysAndCanBeRepeated() {
        insert(Instant.now().minus(31, ChronoUnit.DAYS), "ERROR", "vecchio", UUID.randomUUID(), null);
        insert(Instant.now().minus(29, ChronoUnit.DAYS), "ERROR", "recente", null, null);

        assertThat(scrittore.pulisci()).isEqualTo(1);
        assertThat(scrittore.pulisci()).isZero();
        assertThat(rows()).extracting(r -> r.get("fingerprint")).containsExactly("recente");
    }
}
