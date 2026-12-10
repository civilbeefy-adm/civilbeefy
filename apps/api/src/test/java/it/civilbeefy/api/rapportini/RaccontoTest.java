package it.civilbeefy.api.rapportini;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.ia.MessaggioIa;
import it.civilbeefy.api.ia.ProviderIa;
import it.civilbeefy.api.ia.RichiestaIa;
import it.civilbeefy.api.ia.RispostaIa;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Racconti del rapportino (voce 1.13b): trascrizione automatica dell'audio con un provider IA finto, smistamento tra i
 * gruppi presenti (solo proposta), audio cancellato alla chiusura, rapportino chiuso → 409, idempotenza, isolamento.
 */
@AutoConfigureMockMvc
class RaccontoTest extends TestIntegrazioneBase {

    private static final String SMISTAMENTO = """
            ```json
            {"gruppi":[{"codice":"G1","testo":"Getto della platea","certo":true},
                       {"codice":"G7","testo":"Pulizia baracche","certo":true}],
             "note":"Visita della direzione lavori alle 10","non_assegnato":null}
            ```""";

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

    @MockitoBean
    ProviderIa provider;
    @MockitoBean
    ArchivioAllegati archivio;

    UUID tenant;
    UUID tenantSenzaIa;
    UUID sito;
    UUID rapportino;
    final String ieri = LocalDate.now(ZoneId.of("Europe/Rome")).minusDays(1).toString();

    @BeforeEach
    void setUp() throws Exception {
        tenant = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        tenantSenzaIa = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenant, tenantSenzaIa }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, 'u-cc', id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'", t));
        }
        when(provider.name()).thenReturn("gemini");
        when(provider.chat(any())).thenAnswer(i -> {
            RichiestaIa r = i.getArgument(0);
            return new RispostaIa(r.jsonOutput() ? SMISTAMENTO : "Oggi la ditta Edil Sud ha gettato la platea.",
                    List.of(), "finto", 1000, 200, BigDecimal.ZERO);
        });
        when(archivio.leggi(anyString())).thenReturn(new byte[] { 1, 2, 3 });
        sito = cantiere(tenant);
        rapportino = UUID.randomUUID();
        // Una ditta senza ore segnate: è il gruppo G1 del giorno.
        mvc.perform(put("/api/daily-report-works/" + UUID.randomUUID()).with(capocantiere(tenant))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"reportId":"%s","siteId":"%s","reportDate":"%s","groupKind":"company","groupKey":"Edil Sud",
                         "description":"Casseri"}
                        """.formatted(rapportino, sito, ieri))).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor capocantiere(UUID t) {
        return JwtDiTest.person(t, "u-cc", "Bassi Carlo", "cc@example.com", "admin", "rapportini-giorno:view",
                "rapportini-giorno:edit");
    }

    private UUID cantiere(UUID t) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(capocantiere(t)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"u-cc","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private ResultActions racconto(UUID t, UUID id, UUID cantiere, UUID report, String extra) throws Exception {
        return mvc.perform(put("/api/daily-report-dictations/" + id).with(capocantiere(t))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"reportId":"%s","siteId":"%s","reportDate":"%s"%s}
                        """.formatted(report, cantiere, ieri, extra)));
    }

    private void audio(UUID t, UUID racconto) {
        ContestoTenant.runAs(t, () -> jdbc.update("""
                INSERT INTO attachments (id, tenant_id, entity_type, entity_id, original_filename, mime_type,
                                         size_bytes, sha256, storage_key)
                VALUES (?, ?, 'daily_report_dictations', ?, 'racconto.wav', 'audio/wav', 3, 'abc', ?)
                """, UUID.randomUUID(), t, racconto, "k/" + UUID.randomUUID()));
    }

    private <T> T come(UUID t, Supplier<T> azione) {
        AtomicReference<T> r = new AtomicReference<>();
        ContestoTenant.runAs(t, () -> r.set(azione.get()));
        return r.get();
    }

    private Map<String, Object> attendi(UUID t, UUID id) throws InterruptedException {
        for (int i = 0; i < 100; i++) {
            Map<String, Object> r = come(t, () -> jdbc.queryForMap(
                    "SELECT * FROM daily_report_dictations WHERE id = ?", id));
            if (!"recorded".equals(r.get("status")) && !"transcribing".equals(r.get("status"))) {
                return r;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("Trascrizione non terminata");
    }

    @Test
    void theRecordedAudioIsTranscribedInBackgroundAndTheTextIsThenSortedAsAProposal() throws Exception {
        UUID id = UUID.randomUUID();
        audio(tenant, id);
        racconto(tenant, id, sito, rapportino, ",\"hasAudio\":true,\"durationSeconds\":42")
                .andExpect(status().isOk());

        Map<String, Object> r = attendi(tenant, id);
        assertThat(r.get("status")).isEqualTo("ready");
        assertThat(r.get("text")).isEqualTo("Oggi la ditta Edil Sud ha gettato la platea.");
        ArgumentCaptor<RichiestaIa> richiesta = ArgumentCaptor.forClass(RichiestaIa.class);
        verify(provider).chat(richiesta.capture());
        assertThat(richiesta.getValue().jsonOutput()).isFalse();
        MessaggioIa utente = richiesta.getValue().messages().get(1);
        assertThat(utente.attachments()).singleElement()
                .satisfies(a -> assertThat(a.mimeType()).isEqualTo("audio/wav"));

        // Il capocantiere corregge il testo e smista: la proposta non scrive nelle lavorazioni.
        mvc.perform(post("/api/daily-report-dictations/" + id + "/sort").with(capocantiere(tenant))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Edil Sud ha gettato la platea. Visita DL alle 10.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("Edil Sud ha gettato la platea. Visita DL alle 10."))
                .andExpect(jsonPath("$.proposal.groups.length()").value(1))
                .andExpect(jsonPath("$.proposal.groups[0].kind").value("company"))
                .andExpect(jsonPath("$.proposal.groups[0].key").value("Edil Sud"))
                .andExpect(jsonPath("$.proposal.groups[0].text").value("Getto della platea"))
                .andExpect(jsonPath("$.proposal.groups[0].uncertain").value(false))
                .andExpect(jsonPath("$.proposal.notes").value("Visita della direzione lavori alle 10"))
                // Codice sconosciuto: non si perde, va tra le cose da assegnare a mano.
                .andExpect(jsonPath("$.proposal.unassigned").value("Pulizia baracche"));
        ArgumentCaptor<RichiestaIa> smista = ArgumentCaptor.forClass(RichiestaIa.class);
        verify(provider, org.mockito.Mockito.times(2)).chat(smista.capture());
        assertThat(smista.getValue().jsonOutput()).isTrue();
        assertThat(smista.getValue().messages().get(1).content()).contains("G1: Edil Sud");

        mvc.perform(get("/api/daily-reports/day").param("siteId", sito.toString()).param("date", ieri)
                        .with(capocantiere(tenant)))
                .andExpect(jsonPath("$.works[0].description").value("Casseri"))
                .andExpect(jsonPath("$.dictations[0].status").value("ready"))
                .andExpect(jsonPath("$.dictations[0].hasAudio").value(true));

        racconto(tenant, id, sito, rapportino, ",\"hasAudio\":true,\"status\":\"sorted\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("sorted"));
    }

    @Test
    void closingTheReportDeletesTheAudioKeepsTheTextAndBlocksChanges() throws Exception {
        UUID id = UUID.randomUUID();
        audio(tenant, id);
        racconto(tenant, id, sito, rapportino, ",\"hasAudio\":true").andExpect(status().isOk());
        attendi(tenant, id);
        mvc.perform(put("/api/daily-reports/" + rapportino).with(capocantiere(tenant))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","reportDate":"%s","status":"closed"}
                        """.formatted(sito, ieri))).andExpect(status().isOk());

        Map<String, Object> r = come(tenant, () -> jdbc.queryForMap(
                "SELECT * FROM daily_report_dictations WHERE id = ?", id));
        assertThat(r.get("has_audio")).isEqualTo(false);
        assertThat(r.get("text")).isNotNull();
        Integer audioAttivi = come(tenant, () -> jdbc.queryForObject(
                "SELECT count(*) FROM attachments WHERE entity_id = ? AND deleted_at IS NULL", Integer.class, id));
        assertThat(audioAttivi).isZero();

        racconto(tenant, UUID.randomUUID(), sito, rapportino, ",\"text\":\"Altro\"").andExpect(status().isConflict());
        mvc.perform(post("/api/daily-report-dictations/" + id + "/sort").with(capocantiere(tenant)))
                .andExpect(status().isConflict());
    }

    @Test
    void aWrittenStoryIsReadyAndDeletingItTwiceIsIdempotent() throws Exception {
        UUID id = UUID.randomUUID();
        racconto(tenant, id, sito, rapportino, ",\"text\":\"Edil Sud: platea\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ready"))
                .andExpect(jsonPath("$.hasAudio").value(false))
                .andExpect(jsonPath("$.createdByName").value("Bassi Carlo"));
        mvc.perform(delete("/api/daily-report-dictations/" + id).with(capocantiere(tenant)))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/daily-report-dictations/" + id).with(capocantiere(tenant)))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/daily-reports/day").param("siteId", sito.toString()).param("date", ieri)
                .with(capocantiere(tenant))).andExpect(jsonPath("$.dictations.length()").value(0));
        racconto(tenant, id, sito, rapportino, ",\"text\":\"Di nuovo\"").andExpect(status().isConflict());
        verify(provider, never()).chat(any());
    }

    @Test
    void anotherCompanyCannotReachTheStoryAndWithoutAiTheAudioWaitsForManualText() throws Exception {
        UUID id = UUID.randomUUID();
        racconto(tenant, id, sito, rapportino, ",\"text\":\"Platea\"").andExpect(status().isOk());
        // Il cantiere dell'azienda A non esiste per l'azienda B; il racconto neppure.
        racconto(tenantSenzaIa, id, sito, rapportino, ",\"text\":\"Altro\"").andExpect(status().isNotFound());
        mvc.perform(post("/api/daily-report-dictations/" + id + "/sort").with(capocantiere(tenantSenzaIa)))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/daily-report-dictations/" + id).with(capocantiere(tenantSenzaIa)))
                .andExpect(status().isNoContent());

        UUID sitoB = cantiere(tenantSenzaIa);
        UUID audioB = UUID.randomUUID();
        audio(tenantSenzaIa, audioB);
        racconto(tenantSenzaIa, audioB, sitoB, UUID.randomUUID(), ",\"hasAudio\":true").andExpect(status().isOk());
        Map<String, Object> r = attendi(tenantSenzaIa, audioB);
        assertThat(r.get("status")).isEqualTo("failed");
        assertThat((String) r.get("error")).contains("non disponibile");
        verify(provider, never()).chat(any());

        // Chi legge solo il rapportino non scrive racconti.
        mvc.perform(put("/api/daily-report-dictations/" + UUID.randomUUID())
                .with(JwtDiTest.person(tenant, "u-cc", "X", "x@example.com", "rapportini-giorno:view"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"reportId\":\"%s\",\"siteId\":\"%s\",\"reportDate\":\"%s\"}"
                        .formatted(rapportino, sito, ieri))).andExpect(status().isForbidden());
    }
}
