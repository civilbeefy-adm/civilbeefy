package it.civilbeefy.api.materiali;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.allegati.AllegatoConfermato;
import it.civilbeefy.api.allegati.FileAllegatiService;
import it.civilbeefy.api.allegati.FileAllegatiService.FileAllegato;
import it.civilbeefy.api.ia.IaNonDisponibileException;
import it.civilbeefy.api.ia.MessaggioIa;
import it.civilbeefy.api.ia.ProviderIa;
import it.civilbeefy.api.ia.QuotaIaService;
import it.civilbeefy.api.ia.QuotaIaSuperataException;
import it.civilbeefy.api.ia.RichiestaIa;
import it.civilbeefy.api.ia.RispostaIa;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lettura della foto del DDT con l'IA (voce 1.14b, ADR 0044). Parte da sola sul server quando arriva la prima foto di
 * un DDT da controllare (o quando arriva il DDT, se la foto era già arrivata), così il capocantiere lo trova già
 * letto; il capocantiere può rilanciarla con «Leggi con IA».
 *
 * <p>Al fornitore IA vanno solo le foto del DDT e i nomi dei materiali dell'elenco, nessun dato di persone. La
 * chiamata (fino a 60 secondi) avviene fuori da ogni transazione. Il risultato riempie solo i campi vuoti: se l'IA non
 * è configurata o non risponde, il DDT resta «da controllare» e si compila a mano.
 */
@Service
public class LetturaDdtService {

    static final String IN_CORSO = "pending";
    static final String LETTO = "done";
    static final String NON_RIUSCITA = "failed";

    /** Sotto i 20 MB di una richiesta Gemini con file inline, dopo la codifica base64 (+33%). */
    static final long MASSIMO_BYTE_FOTO = 14L * 1024 * 1024;
    private static final int MASSIMO_MATERIALI = 500;
    private static final int MASSIMO_RIGHE = 200;
    private static final Logger LOG = LoggerFactory.getLogger(LetturaDdtService.class);

    private static final String ISTRUZIONI = """
            Sei un assistente che legge documenti di trasporto (DDT, bolle di consegna) di materiali da cantiere edile \
            italiano. Leggi le immagini (sono le pagine dello stesso DDT, in ordine) e rispondi SOLO con un oggetto \
            JSON con questa forma:
            {"fornitore": string|null, "numero": string|null, "data": "AAAA-MM-GG"|null,
             "righe": [{"descrizione": string, "quantita": number|null, "unita": string|null,
                        "prezzo_unitario": number|null, "materiale": string|null, "certo": boolean}]}
            Regole: "fornitore" è chi emette il DDT (mittente), non il destinatario. Una riga per ogni articolo \
            consegnato; ignora totali, trasporto, imballi a rendere e note. "quantita" con il punto decimale. \
            "unita" come scritta (es. m3, t, kg, pz, m, m2, sacchi). "prezzo_unitario" solo se è scritto sulla bolla. \
            "materiale": il nome ESATTO di un materiale dell'elenco dell'azienda se è chiaramente lo stesso, \
            altrimenti null. "certo": false se un valore della riga è illeggibile o dubbio. Non inventare: se un dato \
            non si legge, metti null.""";

    private final DdtRepository repository;
    private final MaterialeRepository materiali;
    private final FileAllegatiService file;
    private final ProviderIa provider;
    private final QuotaIaService quota;
    private final AbilitazioniService abilitazioni;
    private final DdtService ddt;
    private final ObjectMapper mapper;
    private final TransactionTemplate transazione;
    private final ExecutorService esecutore;

    public LetturaDdtService(DdtRepository repository, MaterialeRepository materiali, FileAllegatiService file,
                             ProviderIa provider, QuotaIaService quota, AbilitazioniService abilitazioni,
                             DdtService ddt, ObjectMapper mapper, PlatformTransactionManager transazioni,
                             @Qualifier("esecutoreLetturaDdt") ExecutorService esecutore) {
        this.repository = repository;
        this.materiali = materiali;
        this.file = file;
        this.provider = provider;
        this.quota = quota;
        this.abilitazioni = abilitazioni;
        this.ddt = ddt;
        this.mapper = mapper;
        this.transazione = new TransactionTemplate(transazioni);
        this.esecutore = esecutore;
    }

    /** Una foto del DDT è arrivata: se il DDT esiste, è da controllare e non è mai stato letto, parte la lettura. */
    @TransactionalEventListener
    public void fotoArrivata(AllegatoConfermato evento) {
        if (FotoDdtConfig.ENTITY_TYPE.equals(evento.entityType())) {
            ContestoTenant.runAs(evento.tenantId(), () -> avviaSeServe(evento.entityId(), evento.userId()));
        }
    }

    /**
     * Lettura automatica in background, una sola volta per DDT. Non fa nulla se l'azienda non ha l'IA nel piano, se
     * l'IA non è configurata o se il DDT non ha ancora foto (la foto può arrivare dopo il DDT, o prima).
     */
    public void avviaSeServe(UUID id, String utente) {
        try {
            prenotaEAvvia(ContestoTenant.require(), id, utente);
        } catch (RuntimeException e) {
            // Mai far fallire il salvataggio del DDT o la conferma della foto per la lettura automatica.
            LOG.warn("Lettura automatica del DDT {} non avviata", id, e);
        }
    }

    private void prenotaEAvvia(UUID tenantId, UUID id, String utente) {
        if ("none".equals(provider.name()) || !abilitazioni.hasFeature(Funzionalita.AI_ASSISTANT)) {
            return;
        }
        boolean prenotata = Boolean.TRUE.equals(transazione.execute(s -> {
            if (!repository.haFoto(tenantId, id)) {
                return false;
            }
            return repository.prenotaLettura(tenantId, id) == 1;
        }));
        if (!prenotata) {
            return;
        }
        try {
            esecutore.execute(() -> ContestoTenant.runAs(tenantId, () -> esegui(tenantId, id, utente)));
        } catch (RejectedExecutionException e) {
            stato(tenantId, id, NON_RIUSCITA, "Server occupato: riprova con «Leggi con IA»");
        }
    }

    /**
     * «Leggi con IA» del capocantiere: rilegge subito e risponde con il DDT aggiornato (o con l'errore nel DDT). Solo
     * su DDT da controllare che chi chiama gestisce.
     */
    public DdtDto leggiOra(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Ddt d = transazione.execute(s -> repository.findByIdAndTenantId(id, tenantId).orElse(null));
        if (d == null || d.isDeleted() || !ddt.puoAccedere(id, utente, autorita, true)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "DDT non trovato");
        }
        if (d.isConfirmed()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il DDT è già confermato");
        }
        if (IN_CORSO.equals(d.getAiStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La lettura con IA è già in corso");
        }
        abilitazioni.requireFeature(Funzionalita.AI_ASSISTANT);
        stato(tenantId, id, IN_CORSO, null);
        esegui(tenantId, id, utente);
        return ddt.leggi(id, utente, autorita);
    }

    /** La lettura vera e propria: non lancia eccezioni, l'esito resta nel DDT ({@code ai_status}, {@code ai_error}). */
    void esegui(UUID tenantId, UUID id, String utente) {
        try {
            quota.checkQuota();
            List<FileAllegato> foto = file.file(FotoDdtConfig.ENTITY_TYPE, id, MASSIMO_BYTE_FOTO);
            if (foto.isEmpty()) {
                stato(tenantId, id, NON_RIUSCITA, "Nessuna foto da leggere");
                return;
            }
            Map<String, UUID> elenco = transazione.execute(s -> elencoMateriali(tenantId));
            RispostaIa risposta = provider.chat(richiesta(tenantId, utente, foto, elenco.keySet()));
            quota.recordUsage(utente, risposta);
            Lettura lettura = interpreta(risposta.content(), elenco);
            transazione.executeWithoutResult(s -> repository.findByIdAndTenantId(id, tenantId)
                    .filter(d -> !d.isDeleted())
                    .ifPresent(d -> {
                        if (d.isConfirmed()) {
                            // Confermato mentre l'IA leggeva: vale quello che ha scritto il capocantiere.
                            d.lettura(LETTO, null);
                        } else {
                            d.applicaLettura(lettura.fornitore(), lettura.numero(), lettura.data(), lettura.righe());
                        }
                        repository.saveAndFlush(d);
                    }));
        } catch (QuotaIaSuperataException e) {
            stato(tenantId, id, NON_RIUSCITA, "Quota IA del mese esaurita: compila a mano");
        } catch (IaNonDisponibileException e) {
            stato(tenantId, id, NON_RIUSCITA, e.getMessage());
        } catch (LetturaNonValidaException e) {
            stato(tenantId, id, NON_RIUSCITA, "L'IA non è riuscita a leggere il DDT: compila a mano");
        } catch (RuntimeException e) {
            LOG.warn("Lettura con IA del DDT {} non riuscita", id, e);
            stato(tenantId, id, NON_RIUSCITA, "Lettura non riuscita: compila a mano o riprova");
        }
    }

    private void stato(UUID tenantId, UUID id, String stato, String errore) {
        transazione.executeWithoutResult(s -> repository.statoLettura(tenantId, id, stato, errore));
    }

    /** Nome in minuscolo → id: solo i nomi vanno al fornitore IA, gli id restano qui. */
    private Map<String, UUID> elencoMateriali(UUID tenantId) {
        Map<String, UUID> elenco = new LinkedHashMap<>();
        for (Materiale m : materiali.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId)) {
            if (elenco.size() >= MASSIMO_MATERIALI) {
                break;
            }
            elenco.put(m.getName(), m.getId());
        }
        return elenco;
    }

    private static RichiestaIa richiesta(UUID tenantId, String utente, List<FileAllegato> foto,
                                         Collection<String> nomi) {
        String testo = nomi.isEmpty()
                ? "Elenco materiali dell'azienda: vuoto (metti sempre \"materiale\": null)."
                : "Elenco materiali dell'azienda:\n- " + String.join("\n- ", nomi);
        List<MessaggioIa.AllegatoIa> immagini = foto.stream()
                .map(f -> new MessaggioIa.AllegatoIa(f.mimeType(), f.data())).toList();
        return new RichiestaIa(tenantId, utente, List.of(
                new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI),
                new MessaggioIa(MessaggioIa.Ruolo.USER, testo, immagini)), List.of(), true);
    }

    /** Ciò che l'IA ha letto, già pulito e con i materiali abbinati. */
    record Lettura(String fornitore, String numero, LocalDate data, List<DdtDto.Riga> righe) {
    }

    static final class LetturaNonValidaException extends RuntimeException {
        LetturaNonValidaException() {
            super(null, null, false, false);
        }
    }

    Lettura interpreta(String testo, Map<String, UUID> elenco) {
        JsonNode radice;
        try {
            radice = mapper.readTree(senzaRecinto(testo));
        } catch (IOException | RuntimeException e) {
            throw new LetturaNonValidaException();
        }
        if (radice == null || !radice.isObject()) {
            throw new LetturaNonValidaException();
        }
        Map<String, UUID> perNome = new HashMap<>();
        elenco.forEach((nome, idMateriale) -> perNome.put(nome.strip().toLowerCase(Locale.ITALIAN), idMateriale));
        List<DdtDto.Riga> righe = new ArrayList<>();
        for (JsonNode r : radice.path("righe")) {
            String descrizione = corto(testo(r, "descrizione"), 300);
            if (descrizione == null || righe.size() >= MASSIMO_RIGHE) {
                continue;
            }
            BigDecimal quantita = numero(r.get("quantita"));
            String materiale = testo(r, "materiale");
            UUID idMateriale = materiale == null ? null : perNome.get(materiale.strip().toLowerCase(Locale.ITALIAN));
            boolean certo = r.path("certo").asBoolean(false) && quantita != null;
            righe.add(new DdtDto.Riga(UUID.randomUUID(), descrizione, quantita, corto(testo(r, "unita"), 20),
                    idMateriale, !certo, numero(r.get("prezzo_unitario")), null, null, null));
        }
        return new Lettura(corto(testo(radice, "fornitore"), 200), corto(testo(radice, "numero"), 60),
                data(testo(radice, "data")), righe);
    }

    private static String senzaRecinto(String testo) {
        String t = testo == null ? "" : testo.strip();
        if (t.startsWith("```")) {
            t = t.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("\\s*```$", "");
        }
        return t;
    }

    private static String testo(JsonNode nodo, String campo) {
        JsonNode v = nodo.get(campo);
        if (v == null || v.isNull() || !v.isValueNode()) {
            return null;
        }
        String s = v.asText().strip();
        return s.isEmpty() ? null : s;
    }

    private static String corto(String s, int massimo) {
        return s == null || s.length() <= massimo ? s : s.substring(0, massimo);
    }

    /** Numero non negativo; accetta anche testo con la virgola decimale («1,5»). */
    private static BigDecimal numero(JsonNode v) {
        if (v == null || v.isNull()) {
            return null;
        }
        try {
            BigDecimal n = v.isNumber() ? v.decimalValue() : new BigDecimal(v.asText().strip().replace(",", "."));
            return n.signum() < 0 ? null : n.stripTrailingZeros();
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
