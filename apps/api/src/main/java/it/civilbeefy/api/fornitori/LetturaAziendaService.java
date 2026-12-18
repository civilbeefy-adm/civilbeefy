package it.civilbeefy.api.fornitori;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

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
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * «Compila in automatico» della scheda azienda (voce 1.18a2): l'IA legge una visura camerale, una fattura (anche XML
 * elettronica: l'azienda è chi la emette), un biglietto da visita o un testo copiato da internet e propone i dati
 * dell'azienda. Non salva niente: risponde con i campi letti e la persona sceglie cosa tenere nella scheda.
 *
 * <p>Al fornitore IA va solo il documento (o il testo) scelto dalla persona. La chiamata avviene senza transazione.
 */
@Service
public class LetturaAziendaService {

    /** Sotto i 20 MB di una richiesta Gemini con file inline, dopo la codifica base64 (+33%). */
    static final int MASSIMO_BYTE = 10 * 1024 * 1024;
    static final int MASSIMO_TESTO = 60_000;

    private static final Set<String> IMMAGINI_E_PDF = Set.of("image/jpeg", "image/png", "image/webp", "image/heic",
            "application/pdf");
    private static final Set<String> XML = Set.of("text/xml", "application/xml");
    private static final Pattern NON_CIFRE = Pattern.compile("\\D");

    private static final String ISTRUZIONI = """
            Sei un assistente che legge documenti di aziende italiane (visura camerale, fattura anche elettronica \
            XML, biglietto da visita, pagina di un sito internet) per compilare la scheda di un fornitore di \
            un'impresa edile. Rispondi SOLO con un oggetto JSON con questa forma:
            {"ragione_sociale": string|null, "partita_iva": string|null, "indirizzo": string|null, \
            "citta": string|null, "cosa_fa": string|null, "referente": string|null, "telefono": string|null, \
            "email": string|null, "pec": string|null, "sito": string|null, "categoria": string|null}
            Regole: in una fattura l'azienda è chi la EMETTE (cedente/prestatore), mai il cliente destinatario. \
            "partita_iva": le 11 cifre senza il prefisso IT. "indirizzo": via e numero civico, senza città. \
            "citta": il comune, con la provincia tra parentesi se scritta (es. "Brescia (BS)"). \
            "cosa_fa": poche parole chiave separate da virgola su cosa fa o vende (es. "calcestruzzo, inerti, \
            pompaggio"); dalla visura usa l'oggetto sociale o l'attività. "referente": nome e cognome della \
            persona di contatto solo se è sul biglietto o indicato come referente, mai il legale rappresentante \
            di una visura. "categoria" una tra materials (fornitura materiali), rentals (noleggi), subcontract \
            (subappalto lavori), piecework (cottimo, manodopera), services (servizi), professionals \
            (professionisti, studi tecnici), other; null se non è chiaro. Non inventare: se un dato non c'è, null.""";

    private final ProviderIa provider;
    private final QuotaIaService quota;
    private final AbilitazioniService abilitazioni;
    private final ObjectMapper mapper;

    public LetturaAziendaService(ProviderIa provider, QuotaIaService quota, AbilitazioniService abilitazioni,
                                 ObjectMapper mapper) {
        this.provider = provider;
        this.quota = quota;
        this.abilitazioni = abilitazioni;
        this.mapper = mapper;
    }

    /** Legge il documento o il testo e risponde con i dati trovati (campi null se assenti). */
    public LetturaAziendaDto leggi(LetturaAziendaDto.Richiesta richiesta, String utente) {
        abilitazioni.requireFeature(Funzionalita.AI_ASSISTANT);
        MessaggioIa messaggio = messaggio(richiesta);
        quota.checkQuota();
        RispostaIa risposta = provider.chat(new RichiestaIa(ContestoTenant.require(), utente, List.of(
                new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI), messaggio), List.of(), true));
        quota.recordUsage(utente, risposta);
        return interpreta(risposta.content());
    }

    /** Il documento come allegato del messaggio (immagine o PDF) o come testo (XML della fattura, testo incollato). */
    static MessaggioIa messaggio(LetturaAziendaDto.Richiesta richiesta) {
        String testo = richiesta.text() == null ? "" : richiesta.text().strip();
        if (richiesta.data() == null || richiesta.data().isBlank()) {
            if (testo.isEmpty()) {
                throw nonValida("Scegli un documento o incolla un testo da leggere");
            }
            return new MessaggioIa(MessaggioIa.Ruolo.USER, "Testo copiato dalla persona:\n" + corto(testo,
                    MASSIMO_TESTO));
        }
        byte[] dati;
        try {
            dati = Base64.getDecoder().decode(richiesta.data().strip());
        } catch (IllegalArgumentException e) {
            throw nonValida("File non leggibile");
        }
        if (dati.length == 0 || dati.length > MASSIMO_BYTE) {
            throw nonValida("Il file supera i 10 MB: scegli un file più piccolo o una foto");
        }
        String tipo = richiesta.mimeType() == null ? "" : richiesta.mimeType().strip().toLowerCase(Locale.ROOT);
        if (XML.contains(tipo)) {
            String xml = new String(dati, StandardCharsets.UTF_8);
            return new MessaggioIa(MessaggioIa.Ruolo.USER, "Fattura elettronica XML:\n" + corto(xml, MASSIMO_TESTO));
        }
        if (!IMMAGINI_E_PDF.contains(tipo)) {
            throw nonValida("Si leggono foto, PDF e fatture XML");
        }
        return new MessaggioIa(MessaggioIa.Ruolo.USER, testo.isEmpty() ? "Documento dell'azienda." : testo,
                List.of(new MessaggioIa.AllegatoIa(tipo, dati)));
    }

    LetturaAziendaDto interpreta(String testo) {
        JsonNode r;
        try {
            r = mapper.readTree(senzaRecinto(testo));
        } catch (IOException | RuntimeException e) {
            r = null;
        }
        if (r == null || !r.isObject()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "L'IA non è riuscita a leggere il documento: compila a mano");
        }
        String categoria = testo(r, "categoria", 20);
        if (categoria != null && !categoria.matches(FornitoreDto.CATEGORIE)) {
            categoria = null;
        }
        String piva = testo(r, "partita_iva", 20);
        if (piva != null) {
            String cifre = NON_CIFRE.matcher(piva.replaceFirst("(?i)^IT", "")).replaceAll("");
            piva = cifre.isEmpty() ? null : cifre;
        }
        return new LetturaAziendaDto(testo(r, "ragione_sociale", 200), categoria, piva,
                testo(r, "indirizzo", 300), testo(r, "citta", 100), testo(r, "cosa_fa", 1000),
                testo(r, "referente", 200), testo(r, "telefono", 50), testo(r, "email", 200), testo(r, "pec", 200),
                testo(r, "sito", 300));
    }

    private static ResponseStatusException nonValida(String motivo) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, motivo);
    }

    private static String senzaRecinto(String testo) {
        String t = testo == null ? "" : testo.strip();
        if (t.startsWith("```")) {
            t = t.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("\\s*```$", "");
        }
        return t;
    }

    private static String testo(JsonNode nodo, String campo, int massimo) {
        JsonNode v = nodo.get(campo);
        if (v == null || v.isNull() || !v.isValueNode()) {
            return null;
        }
        String s = v.asText().strip();
        return s.isEmpty() ? null : corto(s, massimo);
    }

    private static String corto(String s, int massimo) {
        return s.length() <= massimo ? s : s.substring(0, massimo);
    }
}
