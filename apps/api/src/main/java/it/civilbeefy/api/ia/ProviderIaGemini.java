package it.civilbeefy.api.ia;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Provider Google Gemini, tramite l'API {@code generateContent} (ADR 0038).
 *
 * <p>La chiave va nell'header {@code x-goog-api-key}, mai nell'URL, così non finisce nei log.
 * Il piano gratuito di Gemini può usare i contenuti per migliorare i prodotti Google: in produzione
 * con dati reali si usa un progetto con fatturazione attiva, dopo aver verificato il contratto (DPA).
 */
@Component
@ConditionalOnProperty(name = "civil-beefy.ai.provider", havingValue = "gemini")
public class ProviderIaGemini implements ProviderIa {

    static final String BASE_PREDEFINITA = "https://generativelanguage.googleapis.com";
    private static final Pattern MODELLO_VALIDO = Pattern.compile("[A-Za-z0-9._-]{1,100}");
    private static final Duration TIMEOUT_RICHIESTA = Duration.ofSeconds(60);
    /** Chiavi JSON Schema che l'API Gemini non accetta negli argomenti dei tool. */
    private static final Set<String> CHIAVI_NON_SUPPORTATE = Set.of("$schema", "additionalProperties");

    private final IaProperties properties;
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final URI endpoint;

    @Autowired
    public ProviderIaGemini(IaProperties properties, ObjectMapper mapper) {
        this(properties, mapper, BASE_PREDEFINITA,
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    /** Costruttore di test: permette di puntare a un server locale. */
    ProviderIaGemini(IaProperties properties, ObjectMapper mapper, String base, HttpClient http) {
        if (properties.model() == null || !MODELLO_VALIDO.matcher(properties.model()).matches()) {
            throw new IllegalStateException("civil-beefy.ai.model (AI_MODEL) non valido");
        }
        this.properties = properties;
        this.mapper = mapper;
        this.http = http;
        this.endpoint = URI.create(base + "/v1beta/models/" + properties.model() + ":generateContent");
    }

    @Override
    public String name() {
        return "gemini";
    }

    @Override
    public RispostaIa chat(RichiestaIa request) {
        String chiave = properties.apiKey();
        if (chiave == null || chiave.isBlank()) {
            throw new IaNonDisponibileException("Assistente AI non configurato: manca AI_API_KEY");
        }
        HttpRequest richiesta = HttpRequest.newBuilder(endpoint)
                .timeout(TIMEOUT_RICHIESTA)
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", chiave)
                .POST(HttpRequest.BodyPublishers.ofString(costruisciCorpo(request).toString()))
                .build();
        HttpResponse<String> risposta;
        try {
            risposta = http.send(richiesta, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new IaNonDisponibileException("Assistente AI non raggiungibile");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IaNonDisponibileException("Richiesta all'assistente AI interrotta");
        }
        if (risposta.statusCode() != 200) {
            // Il corpo della risposta non si logga: può contenere parte del messaggio dell'utente.
            throw new IaNonDisponibileException("Il fornitore AI ha risposto con HTTP " + risposta.statusCode());
        }
        return leggiRisposta(risposta.body());
    }

    ObjectNode costruisciCorpo(RichiestaIa request) {
        ObjectNode corpo = mapper.createObjectNode();
        ArrayNode contenuti = corpo.putArray("contents");
        List<String> istruzioniDiSistema = new ArrayList<>();
        for (MessaggioIa messaggio : request.messages()) {
            switch (messaggio.role()) {
                case SYSTEM -> istruzioniDiSistema.add(messaggio.content());
                case ASSISTANT -> aggiungiMessaggio(contenuti, "model", messaggio.content());
                // I risultati dei tool sono inviati come testo utente: il formato functionResponse
                // richiede il nome del tool, che il messaggio non porta ancora.
                case USER, TOOL -> aggiungiMessaggio(contenuti, "user", messaggio.content());
            }
            if (messaggio.role() != MessaggioIa.Ruolo.SYSTEM && !messaggio.attachments().isEmpty()) {
                // Immagini e PDF come parti inline dell'ultimo messaggio (documenti brevi, sotto i 20 MB).
                ArrayNode parti = (ArrayNode) contenuti.get(contenuti.size() - 1).get("parts");
                for (MessaggioIa.AllegatoIa a : messaggio.attachments()) {
                    parti.addObject().putObject("inlineData").put("mimeType", a.mimeType())
                            .put("data", Base64.getEncoder().encodeToString(a.data()));
                }
            }
        }
        if (request.jsonOutput()) {
            corpo.putObject("generationConfig").put("responseMimeType", "application/json");
        }
        if (!istruzioniDiSistema.isEmpty()) {
            corpo.putObject("systemInstruction").putArray("parts")
                    .addObject().put("text", String.join("\n\n", istruzioniDiSistema));
        }
        if (!request.tools().isEmpty()) {
            ArrayNode dichiarazioni = corpo.putArray("tools").addObject().putArray("functionDeclarations");
            for (StrumentoIa strumento : request.tools()) {
                ObjectNode dichiarazione = dichiarazioni.addObject();
                dichiarazione.put("name", strumento.name());
                dichiarazione.put("description", strumento.description());
                dichiarazione.set("parameters", pulisciSchema(strumento.inputSchema()));
            }
        }
        return corpo;
    }

    private static void aggiungiMessaggio(ArrayNode contenuti, String ruolo, String testo) {
        contenuti.addObject().put("role", ruolo).putArray("parts").addObject().put("text", testo);
    }

    private JsonNode pulisciSchema(JsonNode nodo) {
        if (nodo.isObject()) {
            ObjectNode copia = mapper.createObjectNode();
            nodo.fields().forEachRemaining(campo -> {
                if (!CHIAVI_NON_SUPPORTATE.contains(campo.getKey())) {
                    copia.set(campo.getKey(), pulisciSchema(campo.getValue()));
                }
            });
            return copia;
        }
        if (nodo.isArray()) {
            ArrayNode copia = mapper.createArrayNode();
            nodo.forEach(elemento -> copia.add(pulisciSchema(elemento)));
            return copia;
        }
        return nodo;
    }

    RispostaIa leggiRisposta(String corpo) {
        JsonNode radice;
        try {
            radice = mapper.readTree(corpo);
        } catch (IOException e) {
            throw new IaNonDisponibileException("Risposta non valida dall'assistente AI");
        }
        JsonNode candidato = radice.path("candidates").path(0);
        if (candidato.isMissingNode()) {
            // Nessun candidato: di solito un blocco di sicurezza del fornitore.
            throw new IaNonDisponibileException("Nessuna risposta dall'assistente AI");
        }
        StringBuilder testo = new StringBuilder();
        List<ChiamataStrumentoIa> chiamate = new ArrayList<>();
        for (JsonNode parte : candidato.path("content").path("parts")) {
            if (parte.hasNonNull("text")) {
                testo.append(parte.get("text").asText());
            }
            JsonNode chiamata = parte.path("functionCall");
            if (!chiamata.isMissingNode()) {
                JsonNode argomenti = chiamata.has("args") ? chiamata.get("args") : mapper.createObjectNode();
                chiamate.add(new ChiamataStrumentoIa(chiamata.path("name").asText(), argomenti));
            }
        }
        JsonNode uso = radice.path("usageMetadata");
        return new RispostaIa(testo.toString(), chiamate, properties.model(),
                uso.path("promptTokenCount").asInt(0), uso.path("candidatesTokenCount").asInt(0),
                BigDecimal.ZERO);
    }
}
