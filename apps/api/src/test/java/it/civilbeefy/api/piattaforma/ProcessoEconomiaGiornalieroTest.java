package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.notifiche.InviatoreEmail;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Processo giornaliero dei pagamenti (voce 1.5b): sospensione automatica oltre la soglia e non ripetuta subito dopo
 * la riattivazione manuale, preavviso, riepilogo email agli amministratori senza doppioni, coda della piattaforma invisibile alle aziende. Ogni test usa un giorno diverso: il processo lavora su
 * tutte le aziende e il riepilogo è unico per giorno e destinatario.
 */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
@TestPropertySource(properties = {
        "civil-beefy.platform.alert-emails=ada@example.com, bea@example.com",
        "civil-beefy.notifications.email.enabled=true",
        "civil-beefy.notifications.email.poll-interval=1h"})
class ProcessoEconomiaGiornalieroTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired ProcessoEconomiaGiornaliero processo;
    @Autowired InviatoreEmail inviatore;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean ArchivioAllegati archivioAllegati;
    @MockitoBean ArchivioContratti archivioContratti;
    @MockitoBean JavaMailSender mailSender;

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder b, String body) {
        return b.with(admin()).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    UUID newCompany() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(json(post("/api/platform/tenants"),
                        PiattaformaApiTest.newTenantJson(id, "pg-" + id.toString().substring(0, 8), 3)))
                .andExpect(status().isCreated());
        return id;
    }

    void putDue(UUID t, LocalDate dueOn, String net) throws Exception {
        mvc.perform(json(put(EconomiaApiTest.base(t) + "/dues/" + UUID.randomUUID()),
                EconomiaApiTest.due(dueOn.withDayOfMonth(1), dueOn, net))).andExpect(status().isOk());
    }

    String statoAzienda(UUID t) throws Exception {
        String body = mvc.perform(get("/api/platform/tenants/" + t).with(admin())).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return body.contains("\"status\":\"suspended\"") ? "suspended" : body.contains("\"status\":\"active\"") ? "active" : body;
    }

    @Test
    void overdueCompanyIsSuspendedOnceAndNotAgainRightAfterManualReactivation() throws Exception {
        // Oggi vero: la riattivazione si registra con l'ora del server.
        LocalDate day = EconomiaApiTest.oggi();
        UUID late = newCompany();
        UUID onTime = newCompany();
        mvc.perform(json(put(EconomiaApiTest.base(late) + "/billing"), "{\"autoSuspendDays\":10}")).andExpect(status().isOk());
        putDue(late, day.minusDays(11), "100");
        putDue(onTime, day.minusDays(10), "100");
        mvc.perform(json(put(EconomiaApiTest.base(onTime) + "/billing"), "{\"autoSuspendDays\":10}")).andExpect(status().isOk());

        ProcessoEconomiaGiornaliero.Esito esito = processo.esegui(day);
        assertThat(esito.eseguito()).isTrue();
        assertThat(esito.sospese()).contains(late).doesNotContain(onTime);
        assertThat(statoAzienda(late)).isEqualTo("suspended");
        assertThat(statoAzienda(onTime)).isEqualTo("active");
        mvc.perform(get(EconomiaApiTest.base(late)).with(admin()))
                .andExpect(jsonPath("$.billing.autoSuspendedAt").isNotEmpty());
        List<Map<String, Object>> audit = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForList(
                "SELECT actor_id, actor_name FROM platform_audit WHERE tenant_id = ? AND action = 'tenant.suspend'", late));
        assertThat(audit).singleElement().satisfies(r -> {
            assertThat(r.get("actor_id")).isEqualTo("system");
            assertThat(r.get("actor_name")).isEqualTo("sistema");
        });

        // Riattivazione manuale: il ritardo si conta di nuovo da oggi, quindi il processo non risospende subito.
        mvc.perform(json(put("/api/platform/tenants/" + late), "{\"name\":\"Rossi S.r.l.\",\"status\":\"active\"}"))
                .andExpect(status().isOk());
        assertThat(processo.esegui(day).sospese()).doesNotContain(late);
        assertThat(statoAzienda(late)).isEqualTo("active");
        // Il debito resta: oltre la soglia contata dalla riattivazione torna sospesa.
        assertThat(processo.esegui(day.plusDays(10)).sospese()).doesNotContain(late);
        assertThat(processo.esegui(day.plusDays(11)).sospese()).contains(late);
    }

    @Test
    void summaryEmailOncePerDayAndRecipientDeliveredAndHiddenFromCompanies() throws Exception {
        LocalDate day = EconomiaApiTest.oggi().plusDays(900);
        UUID warned = newCompany();
        UUID upcoming = newCompany();
        UUID newlyLate = newCompany();
        putDue(warned, day.minusDays(25), "100");    // soglia 30: sospensione tra 6 giorni → preavviso
        putDue(upcoming, day.plusDays(3), "50");
        putDue(newlyLate, day.minusDays(1), "10");

        ProcessoEconomiaGiornaliero.Esito esito = processo.esegui(day);
        assertThat(esito.email()).isEqualTo(2);
        assertThat(esito.sospese()).doesNotContain(warned);
        assertThat(processo.esegui(day).email()).isZero();
        String body = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "SELECT body_text FROM platform_email_outbox WHERE dedupe_key = ?", String.class,
                "economia-riepilogo:" + day + ":ada@example.com"));
        assertThat(body).contains("Preavviso di sospensione automatica", "122,00 €",
                "Nuovi ritardi", "12,20 €", "Scadenze dei prossimi 7 giorni", "61,00 €");

        // Il postino della piattaforma la consegna; un'azienda non vede la coda.
        inviatore.dispatch(500);
        verify(mailSender, atLeast(2)).send(any(SimpleMailMessage.class));
        assertThat(ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "SELECT count(*) FROM platform_email_outbox WHERE dedupe_key LIKE ? AND status = 'sent'", Long.class,
                "economia-riepilogo:" + day + ":%"))).isEqualTo(2L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_email_outbox", Long.class)).isZero();
    }
}
