package it.civilbeefy.api.utenti;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.GestioneRuoliService;
import it.civilbeefy.api.ia.IaNonDisponibileException;
import it.civilbeefy.api.ia.MessaggioIa;
import it.civilbeefy.api.ia.ProviderIa;
import it.civilbeefy.api.ia.QuotaIaService;
import it.civilbeefy.api.ia.RichiestaIa;
import it.civilbeefy.api.ia.RispostaIa;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RichiestaSuggerimento;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.SuggerimentoMappatura;
import org.springframework.stereotype.Service;

/**
 * Suggerimento dell'assistente per l'importazione di utenti da file (roadmap 2.11b): dato l'aspetto di un file Excel o
 * CSV di un'azienda, propone quale colonna è l'email, il nome, il cognome, il nome utente e il ruolo, e a quale ruolo
 * dell'azienda corrisponde ogni valore della colonna del ruolo.
 *
 * <p>Al fornitore IA vanno solo i titoli delle colonne, al massimo 3 righe di esempio ridotte alla sola FORMA (lettere
 * maiuscole {@code X}, minuscole {@code x}, cifre {@code 9}, punteggiatura invariata: nessun dato reale di persone),
 * i valori della colonna del ruolo (mansioni, che il client manda solo se si ripetono) e i nomi dei ruoli
 * dell'azienda. Il suggerimento non crea nulla: l'utente lo vede nei menu dell'associazione e lo conferma o lo
 * corregge; gli utenti si creano poi con l'invito di sempre.
 */
@Service
public class SuggerimentoImportazioneService {

    private static final int MASSIMO_CELLA = 40;
    private static final Pattern LETTERA_MAIUSCOLA = Pattern.compile("\\p{Lu}");
    private static final Pattern LETTERA_MINUSCOLA = Pattern.compile("\\p{Ll}");
    private static final Pattern CIFRA = Pattern.compile("\\p{Nd}");

    private static final String ISTRUZIONI = """
            Aiuti a importare l'elenco dei dipendenti di un'impresa edile italiana da un file Excel. Ti do i titoli \
            delle colonne (con il loro indice, da 0), poche righe di esempio, i valori distinti della colonna dei \
            ruoli e i ruoli disponibili nell'azienda. Per privacy gli esempi non contengono i dati veri ma solo la loro \
            forma: ogni lettera maiuscola è X, ogni minuscola è x, ogni cifra è 9; spazi e punteggiatura restano. \
            Per esempio "Xxxxx Xxxxx" è un nome e un cognome insieme, "xxxx.xxxxx@xxxxx.xx" un indirizzo email, \
            "XXXXX Xxxxx" un cognome in maiuscolo e un nome. Rispondi SOLO con un oggetto JSON con questa forma:
            {"email": int|null, "nome": int|null, "cognome": int|null, "nomeCompleto": int|null, \
            "cognomePrima": boolean, "username": int|null, "ruolo": int|null, "ruoli": {"valore del file": "codice ruolo"}}
            Regole: ogni numero è l'indice di una colonna, mai usato due volte. Decidi le colonne dai TITOLI e da ciò che \
            vale per la maggior parte delle righe, non da una riga sola. Se esiste una colonna per il nome e una per il \
            cognome (titoli come "Nome" e "Cognome"), usale separate ("nome" e "cognome") anche se in qualche riga il \
            nome contiene due parole: le singole righe le sistema chi usa il file. "nomeCompleto" solo se non c'è una \
            colonna del cognome e nome e cognome stanno insieme nella stessa colonna (titoli come "Nominativo" o "Nome \
            e cognome"): allora "nome" e "cognome" sono null e "cognomePrima" dice se il cognome viene prima del nome. \
            Ignora le colonne che non servono (per esempio la ditta). "username" è un nome utente o login, non il nome della persona. "ruolo" è la colonna con \
            mansione, qualifica o ruolo. In "ruoli" associa un valore del file a un ruolo dell'azienda, usando il suo \
            "codice", solo se il significato è chiaramente lo stesso; altrimenti omettilo. Non inventare: se non c'è una colonna adatta, metti null.""";

    private final AbilitazioniService abilitazioni;
    private final QuotaIaService quota;
    private final ProviderIa provider;
    private final GestioneRuoliService ruoli;
    private final ObjectMapper mapper;

    public SuggerimentoImportazioneService(AbilitazioniService abilitazioni, QuotaIaService quota, ProviderIa provider,
                                           GestioneRuoliService ruoli, ObjectMapper mapper) {
        this.abilitazioni = abilitazioni;
        this.quota = quota;
        this.provider = provider;
        this.ruoli = ruoli;
        this.mapper = mapper;
    }

    public SuggerimentoMappatura suggerisci(String utente, RichiestaSuggerimento input) {
        abilitazioni.requireFeature(Funzionalita.AI_ASSISTANT);
        quota.checkQuota();
        var ruoliAzienda = ruoli.elenca();
        List<String> valori = input.roleValues() == null ? List.of() : input.roleValues();
        RispostaIa risposta = provider.chat(new RichiestaIa(ContestoTenant.require(), utente, List.of(
                new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI),
                new MessaggioIa(MessaggioIa.Ruolo.USER, descrivi(input,
                        ruoliAzienda.stream().map(r -> Map.of("codice", r.code(), "nome", r.label())).toList()))),
                List.of(), true));
        quota.recordUsage(utente, risposta);
        return interpreta(risposta.content(), input.headers().size(), new HashSet<>(valori),
                new HashSet<>(ruoliAzienda.stream().map(r -> r.code()).toList()), mapper);
    }

    /** Il messaggio per il modello: titoli con indice, esempi ridotti alla forma, valori dei ruoli e ruoli dell'azienda. */
    String descrivi(RichiestaSuggerimento input, List<Map<String, String>> ruoliAzienda) {
        List<Map<String, Object>> colonne = new ArrayList<>();
        for (int i = 0; i < input.headers().size(); i++) {
            colonne.add(Map.of("indice", i, "titolo", input.headers().get(i)));
        }
        List<List<String>> esempi = new ArrayList<>();
        if (input.sample() != null) {
            for (List<String> riga : input.sample()) {
                esempi.add(riga.stream().map(SuggerimentoImportazioneService::forma).toList());
            }
        }
        Map<String, Object> messaggio = new LinkedHashMap<>();
        messaggio.put("colonne", colonne);
        messaggio.put("righeDiEsempio", esempi);
        messaggio.put("valoriDelRuolo", input.roleValues() == null ? List.of() : input.roleValues());
        messaggio.put("ruoliAzienda", ruoliAzienda);
        try {
            return mapper.writeValueAsString(messaggio);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Riduce una cella alla sua forma: maiuscole in {@code X}, minuscole in {@code x}, cifre in {@code 9}; spazi e
     * punteggiatura restano. Nessun dato reale (nome, email, codice fiscale) arriva al fornitore, ma si distingue
     * ancora «Xxxxx Xxxxx» (nome e cognome insieme) da «xxxx@xxxx.xx» (email). Idempotente: il client lo applica già.
     */
    static String forma(String cella) {
        String c = cella == null ? "" : cella.strip();
        if (c.length() > MASSIMO_CELLA) {
            c = c.substring(0, MASSIMO_CELLA);
        }
        c = LETTERA_MAIUSCOLA.matcher(c).replaceAll("X");
        c = LETTERA_MINUSCOLA.matcher(c).replaceAll("x");
        return CIFRA.matcher(c).replaceAll("9");
    }

    /**
     * Legge la risposta del modello e tiene solo ciò che è sensato: indici nel file e mai ripetuti, valori del ruolo
     * davvero presenti, codici ruolo dell'azienda. Il resto si scarta senza errore (resta da associare a mano).
     */
    static SuggerimentoMappatura interpreta(String testo, int colonne, Set<String> valoriRuolo, Set<String> codici,
                                            ObjectMapper mapper) {
        JsonNode radice;
        try {
            radice = mapper.readTree(senzaRecinto(testo));
        } catch (IOException | RuntimeException e) {
            radice = null;
        }
        if (radice == null || !radice.isObject()) {
            throw new IaNonDisponibileException("L'assistente non ha dato una risposta utilizzabile: associa le colonne a mano");
        }
        Set<Integer> usate = new HashSet<>();
        Integer nomeCompleto = colonna(radice, "nomeCompleto", colonne, usate);
        Integer nome = nomeCompleto != null ? null : colonna(radice, "nome", colonne, usate);
        Integer cognome = nomeCompleto != null ? null : colonna(radice, "cognome", colonne, usate);
        Integer email = colonna(radice, "email", colonne, usate);
        Integer username = colonna(radice, "username", colonne, usate);
        Integer ruolo = colonna(radice, "ruolo", colonne, usate);
        Map<String, String> associazioni = new LinkedHashMap<>();
        if (ruolo != null) {
            radice.path("ruoli").fields().forEachRemaining(e -> {
                String codice = e.getValue().asText(null);
                if (valoriRuolo.contains(e.getKey()) && codice != null && codici.contains(codice)) {
                    associazioni.put(e.getKey(), codice);
                }
            });
        }
        return new SuggerimentoMappatura(email, nome, cognome, nomeCompleto,
                radice.path("cognomePrima").asBoolean(true), username, ruolo, associazioni);
    }

    private static Integer colonna(JsonNode radice, String campo, int colonne, Set<Integer> usate) {
        JsonNode n = radice.get(campo);
        if (n == null || !n.isInt()) {
            return null;
        }
        int i = n.intValue();
        return i >= 0 && i < colonne && usate.add(i) ? i : null;
    }

    private static String senzaRecinto(String testo) {
        String t = testo == null ? "" : testo.strip();
        if (t.startsWith("```")) {
            t = t.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("\\s*```$", "");
        }
        return t;
    }
}
