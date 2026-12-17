package it.civilbeefy.api.materiali;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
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
import it.civilbeefy.api.ia.IaNonDisponibileException;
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
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Lettura del DDT con l'IA (voce 1.14b), con un fornitore IA finto: lettura automatica quando arrivano DDT e foto,
 * campi già scritti non sovrascritti, abbinamento ai materiali, righe incerte, errori che non bloccano, quota e piano.
 */
@AutoConfigureMockMvc
class LetturaDdtTest extends TestIntegrazioneBase {

    private static final String LETTURA = """
            ```json
            {"fornitore":"Calcestruzzi Verdi Srl","numero":"845","data":"2026-12-05",
             "righe":[{"descrizione":"Cemento 32.5 R","quantita":"40,5","unita":"sacchi","prezzo_unitario":4.2,
                       "materiale":"CEMENTO 32.5 r","certo":true},
                      {"descrizione":"Ferro B450C d.12","quantita":null,"unita":"kg","prezzo_unitario":null,
                       "materiale":null,"certo":true}]}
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
    UUID sito;
    UUID cemento;

    @BeforeEach
    void setUp() throws Exception {
        tenant = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        ContestoTenant.runAs(tenant, () -> ruoli.assicuraRuoli(tenant));
        for (String[] r : new String[][] { { "u-cc", "admin" }, { "u-op", "operaio" } }) {
            ContestoTenant.runAs(tenant, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                    r[0], tenant, r[1]));
        }
        when(provider.name()).thenReturn("gemini");
        when(provider.chat(any())).thenReturn(risposta(LETTURA));
        when(archivio.leggi(anyString())).thenReturn(new byte[] { 1, 2, 3 });
        sito = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + sito).with(admin()).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-1","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"u-cc","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        // L'operaio ha ambito «assegnati»: vede il cantiere su cui è impegnata la sua scheda personale.
        ContestoTenant.runAs(tenant, () -> jdbc.update("INSERT INTO workers (id, tenant_id, first_name, last_name, "
                + "user_id, site_id) VALUES (?, ?, 'Mario', 'Rossi', 'u-op', ?)", UUID.randomUUID(), tenant, sito));
        cemento = UUID.randomUUID();
        mvc.perform(put("/api/materials/" + cemento).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Cemento 32.5 R","unit":"sacchi","category":"Leganti"}
                        """)).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin() {
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com", "admin");
    }

    private JwtRequestPostProcessor capocantiere() {
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com", "materiali-ddt:view",
                "materiali-ddt:edit", "materiali-elenco:view", "materiali-elenco:edit");
    }

    private JwtRequestPostProcessor operaio() {
        return JwtDiTest.person(tenant, "u-op", "Operaio", "op@example.com", "materiali-carica-ddt:view",
                "materiali-carica-ddt:edit");
    }

    private static RispostaIa risposta(String testo) {
        return new RispostaIa(testo, List.of(), "finto", 1000, 200, BigDecimal.ZERO);
    }

    private void carica(UUID id) throws Exception {
        mvc.perform(put("/api/delivery-notes/" + id).with(operaio()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","status":"to_review","lines":[]}
                        """.formatted(sito))).andExpect(status().isOk());
    }

    /** Foto già arrivata nell'archivio (allegato confermato). */
    private void foto(UUID ddt) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("""
                INSERT INTO attachments (id, tenant_id, entity_type, entity_id, original_filename, mime_type,
                                         size_bytes, sha256, storage_key)
                VALUES (?, ?, 'delivery_notes', ?, 'ddt.jpg', 'image/jpeg', 3, 'abc', ?)
                """, UUID.randomUUID(), tenant, ddt, "k/" + UUID.randomUUID()));
    }

    private <T> T come(Supplier<T> azione) {
        AtomicReference<T> r = new AtomicReference<>();
        ContestoTenant.runAs(tenant, () -> r.set(azione.get()));
        return r.get();
    }

    private Map<String, Object> ddtDb(UUID id) {
        return come(() -> jdbc.queryForMap("SELECT * FROM delivery_notes WHERE id = ?", id));
    }

    /** La lettura automatica gira in background: aspetta che finisca. */
    private Map<String, Object> attendiLettura(UUID id) throws InterruptedException {
        for (int i = 0; i < 100; i++) {
            Map<String, Object> d = ddtDb(id);
            if (!"pending".equals(d.get("ai_status")) && !"none".equals(d.get("ai_status"))) {
                return d;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("Lettura con IA non terminata");
    }

    @Test
    void thePhotoArrivedBeforeTheNoteSoSavingTheNoteStartsTheReadingInBackground() throws Exception {
        UUID id = UUID.randomUUID();
        foto(id);
        carica(id);

        Map<String, Object> d = attendiLettura(id);
        assertThat(d.get("ai_status")).isEqualTo("done");
        assertThat(d.get("supplier_name")).isEqualTo("Calcestruzzi Verdi Srl");
        assertThat(d.get("number")).isEqualTo("845");
        assertThat(d.get("note_date").toString()).isEqualTo("2026-12-05");
        assertThat(d.get("status")).isEqualTo("to_review");

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .get("/api/delivery-notes/" + id).with(capocantiere()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiStatus").value("done"))
                .andExpect(jsonPath("$.lines.length()").value(2))
                .andExpect(jsonPath("$.lines[0].quantity").value(40.5))
                .andExpect(jsonPath("$.lines[0].materialId").value(cemento.toString()))
                .andExpect(jsonPath("$.lines[0].unitPrice").value(4.2))
                .andExpect(jsonPath("$.lines[0].uncertain").value(false))
                // Quantità illeggibile: riga «da verificare» e materiale nuovo.
                .andExpect(jsonPath("$.lines[1].uncertain").value(true))
                .andExpect(jsonPath("$.lines[1].materialId").doesNotExist());

        // Al fornitore vanno le foto e i nomi dei materiali, in JSON; la chiamata conta nella quota.
        ArgumentCaptor<RichiestaIa> richiesta = ArgumentCaptor.forClass(RichiestaIa.class);
        verify(provider).chat(richiesta.capture());
        assertThat(richiesta.getValue().jsonOutput()).isTrue();
        MessaggioIa utente = richiesta.getValue().messages().get(1);
        assertThat(utente.attachments()).hasSize(1);
        assertThat(utente.attachments().get(0).mimeType()).isEqualTo("image/jpeg");
        assertThat(utente.content()).contains("Cemento 32.5 R").doesNotContain("Operaio", "Capocantiere");
        assertThat(come(() -> jdbc.queryForObject("SELECT count(*) FROM ai_usage WHERE user_id = 'u-op'",
                Integer.class))).isEqualTo(1);

        // Salvare di nuovo il DDT non rilegge: la lettura automatica avviene una volta sola.
        carica(id);
        Thread.sleep(300);
        verify(provider).chat(any());
    }

    @Test
    void withoutPhotosNothingStartsAndReadNowKeepsWhatTheSiteManagerWrote() throws Exception {
        UUID id = UUID.randomUUID();
        carica(id);
        Thread.sleep(300);
        assertThat(ddtDb(id).get("ai_status")).isEqualTo("none");
        verify(provider, never()).chat(any());

        mvc.perform(put("/api/delivery-notes/" + id).with(capocantiere()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"siteId":"%s","supplierName":"Fornitore scritto a mano","status":"to_review","lines":[
                         {"id":"%s","description":"Sabbia","quantity":2,"unit":"m3","uncertain":false}]}
                        """.formatted(sito, UUID.randomUUID()))).andExpect(status().isOk());
        foto(id);

        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(capocantiere()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiStatus").value("done"))
                .andExpect(jsonPath("$.supplierName").value("Fornitore scritto a mano"))
                .andExpect(jsonPath("$.number").value("845"))
                .andExpect(jsonPath("$.lines.length()").value(1))
                .andExpect(jsonPath("$.lines[0].description").value("Sabbia"));
    }

    @Test
    void aFailedReadingLeavesTheNoteToFillByHandWithTheReason() throws Exception {
        when(provider.chat(any())).thenThrow(new IaNonDisponibileException("Assistente AI non raggiungibile"));
        UUID id = UUID.randomUUID();
        carica(id);
        foto(id);
        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(capocantiere()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiStatus").value("failed"))
                .andExpect(jsonPath("$.aiError").value("Assistente AI non raggiungibile"))
                .andExpect(jsonPath("$.status").value("to_review"));

        doReturn(risposta("non è JSON")).when(provider).chat(any());
        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(capocantiere()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiStatus").value("failed"))
                .andExpect(jsonPath("$.aiError").value("L'IA non è riuscita a leggere il DDT: compila a mano"));
    }

    @Test
    void quotaPlanAndPermissionsAreCheckedOnTheServer() throws Exception {
        UUID id = UUID.randomUUID();
        carica(id);
        foto(id);
        // L'operaio carica ma non rilancia la lettura.
        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(operaio())).andExpect(status().isForbidden());

        // Quota del mese esaurita: il DDT resta da compilare a mano, senza chiamare il fornitore.
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE licenses SET ai_quota_monthly = 0 WHERE tenant_id = ?",
                tenant));
        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(capocantiere()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiStatus").value("failed"))
                .andExpect(jsonPath("$.aiError").value("Quota IA del mese esaurita: compila a mano"));
        verify(provider, never()).chat(any());

        // Un DDT confermato non si rilegge.
        UUID confermato = UUID.randomUUID();
        mvc.perform(put("/api/delivery-notes/" + confermato).with(capocantiere())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","status":"confirmed","lines":[
                         {"id":"%s","description":"Sabbia","quantity":2,"unit":"m3","uncertain":false}]}
                        """.formatted(sito, UUID.randomUUID()))).andExpect(status().isOk());
        mvc.perform(post("/api/delivery-notes/" + confermato + "/read").with(capocantiere()))
                .andExpect(status().isConflict());
    }

    @Test
    void withoutTheAiFeatureInThePlanNothingIsSent() throws Exception {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE licenses SET features = '[]'::jsonb WHERE tenant_id = ?",
                tenant));
        UUID id = UUID.randomUUID();
        foto(id);
        carica(id);
        Thread.sleep(300);
        assertThat(ddtDb(id).get("ai_status")).isEqualTo("none");
        mvc.perform(post("/api/delivery-notes/" + id + "/read").with(capocantiere()))
                .andExpect(status().is4xxClientError());
        verify(provider, never()).chat(any());
    }
}
