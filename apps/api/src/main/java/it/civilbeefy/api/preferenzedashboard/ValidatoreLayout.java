package it.civilbeefy.api.preferenzedashboard;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

/**
 * Controlla la struttura del layout: oggetto con {@code versione} (intero 1..1000) e {@code blocchi} (al più
 * {@value #MAX_BLOCCHI}), ciascuno con {@code id} e {@code dimensione} (token brevi), {@code visibile} (booleano) e
 * {@code ordine} (intero 0..{@value #MAX_ORDINE}). Campi sconosciuti respinti: il JSON non è un contenitore libero.
 */
@Component
class ValidatoreLayout {

    static final int MAX_BYTE = 20 * 1024;
    static final int MAX_BLOCCHI = 100;
    static final int MAX_ORDINE = 1000;
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_.-]{1,64}");
    private static final Set<String> CAMPI_LAYOUT = Set.of("versione", "blocchi");
    private static final Set<String> CAMPI_BLOCCO = Set.of("id", "visibile", "ordine", "dimensione");

    private final ObjectMapper objectMapper;

    ValidatoreLayout(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    void valida(JsonNode layout) {
        if (layout == null || !layout.isObject()) {
            throw errore("Il layout deve essere un oggetto");
        }
        try {
            if (objectMapper.writeValueAsBytes(layout).length > MAX_BYTE) {
                throw errore("Layout troppo grande: il massimo è " + MAX_BYTE + " byte");
            }
        } catch (JsonProcessingException e) {
            throw errore("Layout non valido");
        }
        soloCampi(layout, CAMPI_LAYOUT);
        JsonNode versione = layout.get("versione");
        if (versione == null || !versione.isInt() || versione.intValue() < 1 || versione.intValue() > 1000) {
            throw errore("versione: intero tra 1 e 1000");
        }
        JsonNode blocchi = layout.get("blocchi");
        if (blocchi == null || !blocchi.isArray() || blocchi.size() > MAX_BLOCCHI) {
            throw errore("blocchi: elenco di al più " + MAX_BLOCCHI + " elementi");
        }
        Set<String> visti = new HashSet<>();
        for (JsonNode b : blocchi) {
            if (!b.isObject()) {
                throw errore("Ogni blocco deve essere un oggetto");
            }
            soloCampi(b, CAMPI_BLOCCO);
            String id = token(b, "id");
            token(b, "dimensione");
            if (!visti.add(id)) {
                throw errore("Blocco duplicato: " + id);
            }
            JsonNode visibile = b.get("visibile");
            if (visibile == null || !visibile.isBoolean()) {
                throw errore("visibile: booleano");
            }
            JsonNode ordine = b.get("ordine");
            if (ordine == null || !ordine.isInt() || ordine.intValue() < 0 || ordine.intValue() > MAX_ORDINE) {
                throw errore("ordine: intero tra 0 e " + MAX_ORDINE);
            }
        }
    }

    private static String token(JsonNode b, String campo) {
        JsonNode v = b.get(campo);
        if (v == null || !v.isTextual() || !TOKEN.matcher(v.textValue()).matches()) {
            throw errore(campo + ": testo breve (lettere, cifre, . _ -)");
        }
        return v.textValue();
    }

    private static void soloCampi(JsonNode nodo, Set<String> ammessi) {
        nodo.fieldNames().forEachRemaining(n -> {
            if (!ammessi.contains(n)) {
                throw errore("Campo non ammesso: " + n);
            }
        });
    }

    private static PreferenzeNonValideException errore(String messaggio) {
        return new PreferenzeNonValideException(messaggio);
    }
}
