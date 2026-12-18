package it.civilbeefy.api.attrezzature;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.ia.MessaggioIa;
import it.civilbeefy.api.ia.ProviderIa;
import it.civilbeefy.api.ia.QuotaIaService;
import it.civilbeefy.api.ia.RichiestaIa;
import it.civilbeefy.api.ia.RispostaIa;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.tenant.ContestoTenant;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lettura con l'IA di una fattura di manutenzione (voce 1.16e): fornitore (chi emette la fattura), numero, data e una
 * riga per mezzo con tipo, cosa è stato fatto e imponibile. Il mezzo si cerca per targa o matricola, poi per nome,
 * nell'elenco del parco; se non si trova lo sceglie la persona. Non salva niente: compila il modulo, salva la persona.
 *
 * <p>Al fornitore IA vanno solo la fattura e nomi, targhe e matricole dei mezzi, nessun dato di persone.
 */
@Service
public class LetturaFatturaManutenzioneService {

    static final int MASSIMO_BYTE = 10 * 1024 * 1024;
    private static final int MASSIMO_TESTO = 60_000;
    private static final int MASSIMO_MEZZI = 500;
    private static final int MASSIMO_RIGHE = 50;
    private static final Set<String> IMMAGINI_E_PDF = Set.of("image/jpeg", "image/png", "image/webp", "image/heic",
            "application/pdf");
    private static final Set<String> XML = Set.of("text/xml", "application/xml");

    private static final String ISTRUZIONI = """
            Sei un assistente che legge fatture di officine e fornitori per la manutenzione dei mezzi di un'impresa \
            edile italiana (anche fatture elettroniche XML). Rispondi SOLO con un oggetto JSON con questa forma:
            {"fornitore": string|null, "numero": string|null, "data": "AAAA-MM-GG"|null,
             "righe": [{"mezzo": string|null, "tipo": string, "descrizione": string, "imponibile": number|null}]}
            Regole: "fornitore" è chi EMETTE la fattura (cedente/prestatore), mai il cliente. Una riga per ogni mezzo \
            su cui si è lavorato: se la fattura riguarda più mezzi, somma le voci di ciascun mezzo in una riga. \
            "mezzo": il nome ESATTO di un mezzo dell'elenco dell'azienda, riconosciuto prima dalla targa o matricola \
            scritta in fattura, poi dal nome; null se non è chiaro. "tipo" uno tra ordinary (tagliando, manutenzione \
            ordinaria), repair (riparazione), inspection (revisione o verifica), tyres (pneumatici o cingoli), other. \
            "descrizione": in poche parole cosa è stato fatto. "imponibile": importo senza IVA della riga, con il \
            punto decimale. Se nessun mezzo è indicato, una sola riga con "mezzo": null. Non inventare: se un dato \
            non si legge, null.""";

    private final AttrezzaturaRepository attrezzature;
    private final ProviderIa provider;
    private final QuotaIaService quota;
    private final AbilitazioniService abilitazioni;
    private final ObjectMapper mapper;

    public LetturaFatturaManutenzioneService(AttrezzaturaRepository attrezzature, ProviderIa provider,
                                             QuotaIaService quota, AbilitazioniService abilitazioni,
                                             ObjectMapper mapper) {
        this.attrezzature = attrezzature;
        this.provider = provider;
        this.quota = quota;
        this.abilitazioni = abilitazioni;
        this.mapper = mapper;
    }

    /** Il file da leggere: base64 con il suo tipo (foto, PDF o fattura XML). */
    public record Richiesta(@NotBlank @Size(max = 100) String mimeType, @NotBlank @Size(max = 14_000_000) String data) {
    }

    /** Ciò che l'IA ha letto; {@code equipmentId} null quando il mezzo va scelto a mano. */
    public record Lettura(String supplierName, String invoiceNumber, LocalDate invoiceDate, List<RigaLetta> lines) {
    }

    public record RigaLetta(UUID equipmentId, String equipmentText, String kind, String description,
                            BigDecimal taxableAmount) {
    }

    public Lettura leggi(Richiesta richiesta, String utente) {
        abilitazioni.requireFeature(Funzionalita.AI_ASSISTANT);
        MessaggioIa documento = documento(richiesta);
        Map<String, UUID> elenco = elencoMezzi();
        quota.checkQuota();
        String nomi = elenco.isEmpty() ? "Elenco mezzi dell'azienda: vuoto (metti sempre \"mezzo\": null)."
                : "Elenco mezzi dell'azienda (nome — targa o matricola):\n- " + String.join("\n- ", elenco.keySet());
        RispostaIa risposta = provider.chat(new RichiestaIa(ContestoTenant.require(), utente, List.of(
                new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI),
                new MessaggioIa(MessaggioIa.Ruolo.USER, nomi), documento), List.of(), true));
        quota.recordUsage(utente, risposta);
        return interpreta(risposta.content(), elenco);
    }

    /** Voce dell'elenco («nome — targa») → id del mezzo. Solo nomi e targhe vanno all'IA, gli id restano qui. */
    Map<String, UUID> elencoMezzi() {
        Map<String, UUID> elenco = new java.util.LinkedHashMap<>();
        for (Attrezzatura a : attrezzature.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(ContestoTenant.require())) {
            if (elenco.size() >= MASSIMO_MEZZI) {
                break;
            }
            elenco.putIfAbsent(a.getSerial() == null || a.getSerial().isBlank() ? a.getName()
                    : a.getName() + " — " + a.getSerial().strip(), a.getId());
        }
        return elenco;
    }

    private static MessaggioIa documento(Richiesta richiesta) {
        byte[] dati;
        try {
            dati = Base64.getDecoder().decode(richiesta.data().strip());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File non leggibile");
        }
        if (dati.length == 0 || dati.length > MASSIMO_BYTE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Il file supera i 10 MB");
        }
        String tipo = richiesta.mimeType().strip().toLowerCase(Locale.ROOT);
        if (XML.contains(tipo)) {
            String xml = new String(dati, StandardCharsets.UTF_8);
            return new MessaggioIa(MessaggioIa.Ruolo.USER, "Fattura elettronica XML:\n"
                    + (xml.length() > MASSIMO_TESTO ? xml.substring(0, MASSIMO_TESTO) : xml));
        }
        if (!IMMAGINI_E_PDF.contains(tipo)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Si leggono foto, PDF e fatture XML");
        }
        return new MessaggioIa(MessaggioIa.Ruolo.USER, "Fattura da leggere.",
                List.of(new MessaggioIa.AllegatoIa(tipo, dati)));
    }

    Lettura interpreta(String testo, Map<String, UUID> elenco) {
        JsonNode r;
        try {
            String t = testo == null ? "" : testo.strip();
            if (t.startsWith("```")) {
                t = t.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("\\s*```$", "");
            }
            r = mapper.readTree(t);
        } catch (IOException | RuntimeException e) {
            r = null;
        }
        if (r == null || !r.isObject()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "L'IA non è riuscita a leggere la fattura: compila a mano");
        }
        Map<String, UUID> perNome = new HashMap<>();
        elenco.forEach((voce, id) -> {
            perNome.put(normale(voce), id);
            int trattino = voce.indexOf(" — ");
            if (trattino > 0) {
                perNome.putIfAbsent(normale(voce.substring(0, trattino)), id);
                perNome.putIfAbsent(normale(voce.substring(trattino + 3)), id);
            }
        });
        List<RigaLetta> righe = new ArrayList<>();
        for (JsonNode riga : r.path("righe")) {
            if (righe.size() >= MASSIMO_RIGHE) {
                break;
            }
            String descrizione = testo(riga, "descrizione", 1000);
            String mezzo = testo(riga, "mezzo", 200);
            String tipo = testo(riga, "tipo", 20);
            if (tipo == null || !tipo.matches(FatturaManutenzioneDto.TIPI)) {
                tipo = "other";
            }
            righe.add(new RigaLetta(mezzo == null ? null : perNome.get(normale(mezzo)), mezzo, tipo,
                    descrizione == null ? "" : descrizione, numero(riga.get("imponibile"))));
        }
        return new Lettura(testo(r, "fornitore", 200), testo(r, "numero", 60), data(testo(r, "data", 20)), righe);
    }

    private static String normale(String s) {
        return s.strip().toLowerCase(Locale.ITALIAN).replaceAll("\\s+", " ");
    }

    private static String testo(JsonNode nodo, String campo, int massimo) {
        JsonNode v = nodo.get(campo);
        if (v == null || v.isNull() || !v.isValueNode()) {
            return null;
        }
        String s = v.asText().strip();
        return s.isEmpty() ? null : s.length() <= massimo ? s : s.substring(0, massimo);
    }

    private static BigDecimal numero(JsonNode v) {
        if (v == null || v.isNull()) {
            return null;
        }
        try {
            BigDecimal n = v.isNumber() ? v.decimalValue() : new BigDecimal(v.asText().strip().replace(",", "."));
            return n.signum() < 0 ? null : n.setScale(2, java.math.RoundingMode.HALF_UP);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static LocalDate data(String s) {
        if (s == null) {
            return null;
        }
        try {
            return LocalDate.parse(s);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
