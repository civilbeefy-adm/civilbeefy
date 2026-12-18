package it.civilbeefy.api.fornitori;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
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
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * «Compila in automatico» della scheda azienda (voce 1.18a2), con un fornitore IA finto: fattura XML letta come
 * testo, foto e PDF come allegato, dati ripuliti, niente salvato, permessi, piano senza IA, documenti della scheda.
 */
@AutoConfigureMockMvc
class LetturaAziendaTest extends TestIntegrazioneBase {

    private static final String LETTURA = """
            ```json
            {"ragione_sociale":"Calcestruzzi Verdi Srl","partita_iva":"IT 01234567897","indirizzo":"Via Roma 1",
             "citta":"Brescia (BS)","cosa_fa":"calcestruzzo, inerti","referente":null,"telefono":"030 123456",
             "email":"info@verdi.it","pec":"verdi@pec.it","sito":"www.verdi.it","categoria":"fornitura"}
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

    @MockitoBean
    ProviderIa provider;

    UUID tenant;

    @BeforeEach
    void setUp() {
        tenant = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        ContestoTenant.runAs(tenant, () -> ruoli.assicuraRuoli(tenant));
        when(provider.name()).thenReturn("gemini");
        when(provider.chat(any())).thenReturn(new RispostaIa(LETTURA, List.of(), "finto", 1000, 200,
                BigDecimal.ZERO));
    }

    private JwtRequestPostProcessor ufficio(UUID t) {
        return JwtDiTest.person(t, "u-uff", "Ufficio", "u@example.com", "fornitori-indagine:view",
                "fornitori-indagine:edit", "attachments:read", "attachments:write");
    }

    private ResultActions leggi(JwtRequestPostProcessor chi, String corpo) throws Exception {
        return mvc.perform(post("/api/suppliers/read").with(chi).contentType(MediaType.APPLICATION_JSON)
                .content(corpo));
    }

    private static String base64(String s) {
        return Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void fatturaXmlLettaComeTestoEDatiRipuliti() throws Exception {
        String xml = "<FatturaElettronica><CedentePrestatore>Calcestruzzi Verdi</CedentePrestatore>"
                + "</FatturaElettronica>";
        leggi(ufficio(tenant), """
                {"mimeType":"text/xml","data":"%s"}""".formatted(base64(xml)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Calcestruzzi Verdi Srl"))
                .andExpect(jsonPath("$.vatNumber").value("01234567897"))
                .andExpect(jsonPath("$.city").value("Brescia (BS)"))
                .andExpect(jsonPath("$.keywords").value("calcestruzzo, inerti"))
                .andExpect(jsonPath("$.contactName").doesNotExist())
                // Una categoria fuori elenco non passa.
                .andExpect(jsonPath("$.category").doesNotExist());
        ArgumentCaptor<RichiestaIa> richiesta = ArgumentCaptor.forClass(RichiestaIa.class);
        verify(provider).chat(richiesta.capture());
        MessaggioIa utente = richiesta.getValue().messages().get(1);
        assertThat(utente.content()).contains("CedentePrestatore");
        assertThat(utente.attachments()).isEmpty();
        assertThat(richiesta.getValue().jsonOutput()).isTrue();
        // Non salva niente: l'elenco resta vuoto.
        mvc.perform(get("/api/suppliers")
                .with(ufficio(tenant))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void fotoOPdfComeAllegatoETestoIncollato() throws Exception {
        leggi(ufficio(tenant), """
                {"mimeType":"application/pdf","data":"%s"}""".formatted(base64("%PDF-1.4"))).andExpect(status().isOk());
        leggi(ufficio(tenant), """
                {"text":"Edil Bianchi snc - noleggio gru - Via Po 3, Torino"}""").andExpect(status().isOk());
        ArgumentCaptor<RichiestaIa> richiesta = ArgumentCaptor.forClass(RichiestaIa.class);
        verify(provider, times(2)).chat(richiesta.capture());
        MessaggioIa pdf = richiesta.getAllValues().get(0).messages().get(1);
        assertThat(pdf.attachments()).singleElement().satisfies(a -> assertThat(a.mimeType())
                .isEqualTo("application/pdf"));
        assertThat(richiesta.getAllValues().get(1).messages().get(1).content()).contains("noleggio gru");
    }

    @Test
    void richiesteNonValideErisposteIlleggibili() throws Exception {
        leggi(ufficio(tenant), "{}").andExpect(status().isBadRequest());
        leggi(ufficio(tenant), """
                {"mimeType":"application/zip","data":"%s"}""".formatted(base64("PK"))).andExpect(status().isBadRequest());
        leggi(ufficio(tenant), """
                {"mimeType":"image/jpeg","data":"non base64 !!"}""").andExpect(status().isBadRequest());
        when(provider.chat(any())).thenReturn(new RispostaIa("non è JSON", List.of(), "finto", 10, 2,
                BigDecimal.ZERO));
        leggi(ufficio(tenant), """
                {"text":"qualcosa"}""").andExpect(status().isUnprocessableEntity());
    }

    @Test
    void servePermessoDiModificaEIaNelPiano() throws Exception {
        leggi(JwtDiTest.person(tenant, "u-v", "Vede", "v@example.com", "fornitori-indagine:view"), """
                {"text":"Rossi Srl"}""").andExpect(status().isForbidden());
        UUID base = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        leggi(ufficio(base), """
                {"text":"Rossi Srl"}""").andExpect(status().isForbidden());
        verify(provider, never()).chat(any());
    }

    @Test
    void documentiAllegatiAllaScheda() throws Exception {
        UUID azienda = UUID.randomUUID();
        String allegato = """
                {"id":"%s","entityType":"suppliers","entityId":"%s","filename":"visura.pdf",
                 "mimeType":"application/pdf","sizeBytes":1024}
                """;
        mvc.perform(post("/api/attachments/upload-url").with(ufficio(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content(allegato.formatted(UUID.randomUUID(), azienda))).andExpect(status().isOk());
        // Chi vede soltanto l'Indagine di mercato non carica documenti.
        mvc.perform(post("/api/attachments/upload-url")
                .with(JwtDiTest.person(tenant, "u-v", "Vede", "v@example.com", "fornitori-indagine:view",
                        "attachments:read", "attachments:write"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(allegato.formatted(UUID.randomUUID(), azienda))).andExpect(status().isForbidden());
    }
}
