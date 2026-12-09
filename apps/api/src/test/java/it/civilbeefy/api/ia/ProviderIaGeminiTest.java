package it.civilbeefy.api.ia;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Test del provider Gemini contro un server HTTP locale: nessuna chiamata di rete reale. */
class ProviderIaGeminiTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<String> chiaveRicevuta = new AtomicReference<>();
    private final AtomicReference<String> corpoRicevuto = new AtomicReference<>();
    private HttpServer server;
    private int status = 200;
    private String rispostaJson = "{}";

    @BeforeEach
    void avvia() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            chiaveRicevuta.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
            corpoRicevuto.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = rispostaJson.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        });
        server.start();
    }

    @AfterEach
    void ferma() {
        server.stop(0);
    }

    private ProviderIaGemini provider(String chiave) {
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        IaProperties props = new IaProperties("gemini", chiave, "gemini-2.5-flash");
        return new ProviderIaGemini(props, mapper, base, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
    }

    private static RichiestaIa richiesta() {
        return new RichiestaIa(UUID.randomUUID(), "utente-1",
                List.of(new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, "Sei l'assistente di Civil Beefy"),
                        new MessaggioIa(MessaggioIa.Ruolo.USER, "Quanti utenti ho?")),
                List.of());
    }

    @Test
    void mappaTestoEConsumoEMandaLaChiaveNellHeader() throws Exception {
        rispostaJson = """
                {"candidates":[{"content":{"parts":[{"text":"Hai 3 utenti."}]}}],
                 "usageMetadata":{"promptTokenCount":42,"candidatesTokenCount":7}}""";

        RispostaIa risposta = provider("chiave-test").chat(richiesta());

        assertThat(risposta.content()).isEqualTo("Hai 3 utenti.");
        assertThat(risposta.inputTokens()).isEqualTo(42);
        assertThat(risposta.outputTokens()).isEqualTo(7);
        assertThat(risposta.model()).isEqualTo("gemini-2.5-flash");
        assertThat(chiaveRicevuta.get()).isEqualTo("chiave-test");
        assertThat(corpoRicevuto.get()).contains("systemInstruction").contains("Quanti utenti ho?");
    }

    @Test
    void mappaLeChiamateDiStrumento() {
        rispostaJson = """
                {"candidates":[{"content":{"parts":[{"functionCall":{"name":"contaUtenti","args":{"tenant":"x"}}}]}}]}""";

        RispostaIa risposta = provider("chiave-test").chat(richiesta());

        assertThat(risposta.toolCalls()).hasSize(1);
        assertThat(risposta.toolCalls().get(0).toolName()).isEqualTo("contaUtenti");
        assertThat(risposta.toolCalls().get(0).arguments().get("tenant").asText()).isEqualTo("x");
    }

    @Test
    void erroreHttpDelFornitoreNonEsponeLaChiave() {
        status = 500;
        rispostaJson = "{\"error\":\"boom\"}";

        assertThatThrownBy(() -> provider("chiave-segreta").chat(richiesta()))
                .isInstanceOf(IaNonDisponibileException.class)
                .hasMessageNotContaining("chiave-segreta");
    }

    @Test
    void senzaChiaveNonChiamaIlFornitore() {
        assertThatThrownBy(() -> provider("").chat(richiesta()))
                .isInstanceOf(IaNonDisponibileException.class)
                .hasMessageContaining("AI_API_KEY");
        assertThat(chiaveRicevuta.get()).isNull();
    }

    @Test
    void mandaLeImmaginiInlineEChiedeIlJson() {
        RichiestaIa r = new RichiestaIa(UUID.randomUUID(), "utente-1", List.of(
                new MessaggioIa(MessaggioIa.Ruolo.USER, "Leggi il DDT",
                        List.of(new MessaggioIa.AllegatoIa("image/jpeg", new byte[] { 1, 2, 3 })))),
                List.of(), true);

        var corpo = provider("chiave-test").costruisciCorpo(r);

        var parti = corpo.path("contents").path(0).path("parts");
        assertThat(parti.path(0).path("text").asText()).isEqualTo("Leggi il DDT");
        assertThat(parti.path(1).path("inlineData").path("mimeType").asText()).isEqualTo("image/jpeg");
        assertThat(parti.path(1).path("inlineData").path("data").asText()).isEqualTo("AQID");
        assertThat(corpo.path("generationConfig").path("responseMimeType").asText()).isEqualTo("application/json");
        assertThat(provider("chiave-test").costruisciCorpo(richiesta()).has("generationConfig")).isFalse();
    }
}
