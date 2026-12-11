package it.civilbeefy.api.rapportini;

import java.io.IOException;
import java.time.Instant;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.AmbitiDati;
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
 * Racconti del rapportino (voce 1.13b, ADR 0047). Il capocantiere registra a voce (audio WAV salvato sul dispositivo
 * anche offline) o scrive il racconto della giornata; quando l'audio arriva il server lo fa trascrivere dall'IA, una
 * volta, in background. «Smista tra le ditte» chiede all'IA di dividere il testo tra i gruppi presenti e le note del
 * giorno: è solo una proposta, che il capocantiere corregge e aggiunge alle lavorazioni (domanda V3).
 *
 * <p>All'IA vanno l'audio o il testo del racconto e le etichette dei gruppi presenti (cognomi delle squadre, nomi delle
 * ditte), con il codice G1, G2… al posto degli id. Le chiamate (fino a 60 secondi) avvengono fuori da ogni transazione.
 */
@Service
public class RaccontoService {

    static final String EDIT = "rapportini-giorno:edit";

    /** Sotto i 20 MB di una richiesta con file inline dopo la codifica base64: circa 7 minuti di WAV a 16 kHz. */
    static final long MASSIMO_BYTE_AUDIO = 14L * 1024 * 1024;
    private static final String TIPO_CANTIERE = "cantiere";
    private static final Logger LOG = LoggerFactory.getLogger(RaccontoService.class);

    private static final String ISTRUZIONI_TRASCRIZIONE = """
            Sei un assistente che trascrive i messaggi vocali dei capocantiere di un'impresa edile italiana. \
            Trascrivi fedelmente in italiano quello che dice la persona, con la punteggiatura, senza riassumere, \
            senza commenti e senza aggiungere nulla. Correggi solo le parole ripetute e gli intercalari. Se l'audio \
            non contiene parole, rispondi con una riga vuota.""";

    private static final String ISTRUZIONI_SMISTAMENTO = """
            Sei l'assistente del capocantiere di un'impresa edile italiana. Ricevi il racconto della giornata in \
            cantiere e l'elenco delle squadre e delle ditte presenti, ognuna con un codice (G1, G2…). Dividi il \
            racconto: a ogni gruppo le lavorazioni che ha fatto, scritte in modo breve e chiaro, in italiano, come in \
            un rapportino di cantiere. Le cose che non sono il lavoro di un gruppo (visite della direzione lavori, \
            prove e collaudi, ordini di servizio, consegne di materiale, incidenti, meteo) vanno nelle note del \
            giorno. Rispondi SOLO con un oggetto JSON con questa forma:
            {"gruppi": [{"codice": "G1", "testo": string, "certo": boolean}], "note": string|null, \
            "non_assegnato": string|null}
            Regole: metti solo i gruppi di cui il racconto parla. "certo": false se non sei sicuro che quel lavoro sia \
            di quel gruppo. Quello che non sai a chi dare va in "non_assegnato". Non inventare lavori che non sono nel \
            racconto.""";

    private final RaccontoRepository repository;
    private final RapportinoService rapportini;
    private final FileAllegatiService file;
    private final ProviderIa provider;
    private final QuotaIaService quota;
    private final AbilitazioniService abilitazioni;
    private final AmbitiDati ambiti;
    private final ObjectMapper mapper;
    private final TransactionTemplate transazione;
    private final ExecutorService esecutore;
    private final Clock clock;

    public RaccontoService(RaccontoRepository repository, RapportinoService rapportini, FileAllegatiService file,
                           ProviderIa provider, QuotaIaService quota, AbilitazioniService abilitazioni,
                           AmbitiDati ambiti, ObjectMapper mapper, PlatformTransactionManager transazioni,
                           @Qualifier("esecutoreRacconti") ExecutorService esecutore, Clock clock) {
        this.repository = repository;
        this.rapportini = rapportini;
        this.file = file;
        this.provider = provider;
        this.quota = quota;
        this.abilitazioni = abilitazioni;
        this.ambiti = ambiti;
        this.mapper = mapper;
        this.transazione = new TransactionTemplate(transazioni);
        this.esecutore = esecutore;
        this.clock = clock;
    }

    /**
     * Upsert idempotente (anche dalla outbox): nuovo racconto (registrato o scritto), testo corretto, «aggiunto al
     * rapportino» ({@code sorted}). Crea il rapportino se non c'è; un rapportino chiuso risponde 409.
     */
    public RaccontoDto upsert(UUID id, RaccontoDto.Input input, String utente, String nome) {
        UUID tenantId = ContestoTenant.require();
        Racconto salvato = transazione.execute(s -> {
            Rapportino r = rapportini.apertoPerScrivere(tenantId, input.reportId(), input.siteId(), input.reportDate(),
                    utente);
            Instant at = clock.instant();
            Optional<Racconto> esistente = repository.findByIdAndTenantId(id, tenantId);
            if (esistente.filter(Racconto::isDeleted).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Il racconto è stato eliminato");
            }
            if (esistente.isPresent() && !esistente.get().getReportId().equals(r.getId())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Il racconto è di un altro rapportino");
            }
            Racconto x = esistente.orElseGet(() -> new Racconto(id, tenantId, r.getId(), r.getSiteId(),
                    r.getReportDate(), input.hasAudio(), input.durationSeconds(), utente, nome, at));
            if (input.text() != null || esistente.isEmpty()) {
                x.scrivi(input.text(), utente, at);
            }
            if (Racconto.SMISTATO.equals(input.status())) {
                x.smistato(utente, at);
            }
            return repository.saveAndFlush(x);
        });
        if (Racconto.REGISTRATO.equals(salvato.getStatus())) {
            // L'audio può essere arrivato prima del racconto (coda offline): in quel caso la trascrizione parte ora.
            avviaSeServe(salvato.getId(), utente);
        }
        return RaccontoDto.from(salvato);
    }

    /** Cancellazione logica, idempotente, con l'audio; 204 anche se non esiste o non è nell'ambito. */
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        transazione.executeWithoutResult(s -> repository.findByIdAndTenantId(id, tenantId)
                .filter(r -> !r.isDeleted())
                .filter(r -> ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.getSiteId()))
                .ifPresent(r -> {
                    r.markDeleted(utente, clock.instant());
                    file.cancella(AllegatiRapportiniConfig.AUDIO_RACCONTI, List.of(id), utente);
                    repository.saveAndFlush(r);
                }));
    }

    /** L'audio di un racconto è arrivato: se il racconto esiste ed è ancora da trascrivere, parte la trascrizione. */
    @TransactionalEventListener
    public void audioArrivato(AllegatoConfermato evento) {
        if (AllegatiRapportiniConfig.AUDIO_RACCONTI.equals(evento.entityType())) {
            ContestoTenant.runAs(evento.tenantId(), () -> avviaSeServe(evento.entityId(), evento.userId()));
        }
    }

    /** Trascrizione automatica in background, una volta per racconto. Non fa nulla senza IA o senza audio arrivato. */
    void avviaSeServe(UUID id, String utente) {
        try {
            UUID tenantId = ContestoTenant.require();
            if (!iaDisponibile()) {
                transazione.executeWithoutResult(s -> repository.findByIdAndTenantId(id, tenantId)
                        .filter(r -> Racconto.REGISTRATO.equals(r.getStatus()))
                        .ifPresent(r -> repository.stato(tenantId, id, Racconto.NON_RIUSCITO,
                                "Trascrizione con IA non disponibile: ascolta e scrivi a mano")));
                return;
            }
            boolean prenotata = Boolean.TRUE.equals(transazione.execute(s ->
                    repository.haAudio(tenantId, id) && repository.prenota(tenantId, id) == 1));
            if (!prenotata) {
                return;
            }
            try {
                esecutore.execute(() -> ContestoTenant.runAs(tenantId, () -> trascrivi(tenantId, id, utente)));
            } catch (RejectedExecutionException e) {
                stato(tenantId, id, Racconto.NON_RIUSCITO, "Server occupato: riprova con «Trascrivi di nuovo»");
            }
        } catch (RuntimeException e) {
            // Mai far fallire il salvataggio del racconto o la conferma dell'audio per la trascrizione automatica.
            LOG.warn("Trascrizione del racconto {} non avviata", id, e);
        }
    }

    /** «Trascrivi di nuovo»: subito, e risponde con il racconto aggiornato (o con l'errore nel racconto). */
    public RaccontoDto trascriviOra(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        Racconto r = leggibile(tenantId, id, utente);
        if (!r.isHasAudio()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il racconto non ha l'audio");
        }
        if (Racconto.IN_TRASCRIZIONE.equals(r.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La trascrizione è già in corso");
        }
        abilitazioni.requireFeature(Funzionalita.AI_ASSISTANT);
        stato(tenantId, id, Racconto.IN_TRASCRIZIONE, null);
        trascrivi(tenantId, id, utente);
        return RaccontoDto.from(transazione.execute(s -> repository.findByIdAndTenantId(id, tenantId).orElseThrow()));
    }

    /** La trascrizione vera e propria: non lancia eccezioni, l'esito resta nel racconto. */
    void trascrivi(UUID tenantId, UUID id, String utente) {
        try {
            quota.checkQuota();
            List<FileAllegato> audio = file.file(AllegatiRapportiniConfig.AUDIO_RACCONTI, id, MASSIMO_BYTE_AUDIO);
            if (audio.isEmpty()) {
                stato(tenantId, id, Racconto.NON_RIUSCITO, "Audio non arrivato o troppo lungo: scrivi a mano");
                return;
            }
            RispostaIa risposta = provider.chat(new RichiestaIa(tenantId, utente, List.of(
                    new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI_TRASCRIZIONE),
                    new MessaggioIa(MessaggioIa.Ruolo.USER, "Trascrivi questo messaggio vocale.",
                            audio.stream().map(f -> new MessaggioIa.AllegatoIa(f.mimeType(), f.data())).toList())),
                    List.of(), false));
            quota.recordUsage(utente, risposta);
            String testo = risposta.content() == null ? "" : risposta.content().strip();
            if (testo.isEmpty()) {
                stato(tenantId, id, Racconto.NON_RIUSCITO, "Nel vocale non si sentono parole: registra di nuovo");
                return;
            }
            String finale = testo.length() > 20000 ? testo.substring(0, 20000) : testo;
            transazione.executeWithoutResult(s -> repository.findByIdAndTenantId(id, tenantId)
                    .filter(r -> !r.isDeleted())
                    .ifPresent(r -> {
                        r.trascritto(finale, clock.instant());
                        repository.saveAndFlush(r);
                    }));
        } catch (QuotaIaSuperataException e) {
            stato(tenantId, id, Racconto.NON_RIUSCITO, "Quota IA del mese esaurita: ascolta e scrivi a mano");
        } catch (IaNonDisponibileException e) {
            stato(tenantId, id, Racconto.NON_RIUSCITO, e.getMessage());
        } catch (RuntimeException e) {
            LOG.warn("Trascrizione del racconto {} non riuscita", id, e);
            stato(tenantId, id, Racconto.NON_RIUSCITO, "Trascrizione non riuscita: riprova o scrivi a mano");
        }
    }

    /**
     * «Smista tra le ditte»: l'IA divide il testo tra i gruppi presenti nel rapportino del giorno. Salva e restituisce
     * la proposta; nelle lavorazioni scrive il client, quando il capocantiere preme «Aggiungi».
     */
    public RaccontoDto smista(UUID id, RaccontoDto.Smista input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Racconto r = leggibile(tenantId, id, utente);
        String testo = input != null && input.text() != null && !input.text().isBlank() ? input.text().strip()
                : r.getText();
        if (testo == null || testo.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Il racconto è vuoto");
        }
        RapportinoDto.Giorno giorno = rapportini.giorno(r.getSiteId(), r.getReportDate(), utente);
        if (giorno.report() != null && Rapportino.CHIUSO.equals(giorno.report().status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il rapportino è chiuso: riaprilo per modificarlo");
        }
        Map<String, RapportinoDto.Gruppo> codici = gruppi(giorno);
        if (!iaDisponibile()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Smistamento con IA non disponibile");
        }
        RaccontoDto.Proposta proposta;
        try {
            quota.checkQuota();
            StringBuilder elenco = new StringBuilder("Squadre e ditte presenti:\n");
            codici.forEach((codice, g) -> elenco.append(codice).append(": ").append(g.label()).append('\n'));
            if (codici.isEmpty()) {
                elenco.append("(nessuna: metti tutto nelle note o in non_assegnato)\n");
            }
            RispostaIa risposta = provider.chat(new RichiestaIa(tenantId, utente, List.of(
                    new MessaggioIa(MessaggioIa.Ruolo.SYSTEM, ISTRUZIONI_SMISTAMENTO),
                    new MessaggioIa(MessaggioIa.Ruolo.USER, elenco + "\nRacconto:\n" + testo)), List.of(), true));
            quota.recordUsage(utente, risposta);
            proposta = interpreta(risposta.content(), codici);
        } catch (QuotaIaSuperataException e) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Quota IA del mese esaurita");
        } catch (IaNonDisponibileException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, e.getMessage());
        }
        RaccontoDto.Proposta finale = proposta;
        return RaccontoDto.from(transazione.execute(s -> {
            Racconto x = repository.findByIdAndTenantId(id, tenantId).filter(y -> !y.isDeleted())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Racconto non trovato"));
            x.proposta(testo, finale, utente, clock.instant());
            return repository.saveAndFlush(x);
        }));
    }

    /** Controllo di riga dell'audio: chi scrive il rapportino del cantiere (l'audio può arrivare prima del racconto). */
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null || !autorita.contains(EDIT)) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<Racconto> r = repository.findByIdAndTenantId(id, tenantId);
        if (r.isEmpty()) {
            return scrittura;
        }
        return !r.get().isDeleted()
                && ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.get().getSiteId());
    }

    /** Gruppi presenti e gruppi con lavorazioni scritte (es. ditte senza ore), con il codice per l'IA. */
    static Map<String, RapportinoDto.Gruppo> gruppi(RapportinoDto.Giorno giorno) {
        Map<String, RapportinoDto.Gruppo> codici = new LinkedHashMap<>();
        List<String> chiavi = new ArrayList<>();
        for (RapportinoDto.Gruppo g : giorno.groups()) {
            chiavi.add(g.kind() + "|" + g.key());
            codici.put("G" + (codici.size() + 1), g);
        }
        for (RapportinoDto.Lavorazione l : giorno.works()) {
            if (!chiavi.contains(l.groupKind() + "|" + l.groupKey())) {
                chiavi.add(l.groupKind() + "|" + l.groupKey());
                codici.put("G" + (codici.size() + 1), new RapportinoDto.Gruppo(l.groupKind(), l.groupKey(),
                        l.groupKey(), List.of(), null, null, null));
            }
        }
        return codici;
    }

    RaccontoDto.Proposta interpreta(String testo, Map<String, RapportinoDto.Gruppo> codici) {
        JsonNode radice;
        try {
            radice = mapper.readTree(senzaRecinto(testo));
        } catch (IOException | RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "L'IA non ha risposto in modo leggibile: riprova");
        }
        if (radice == null || !radice.isObject()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "L'IA non ha risposto in modo leggibile: riprova");
        }
        Map<String, RaccontoDto.Parte> parti = new LinkedHashMap<>();
        StringBuilder senzaGruppo = new StringBuilder(Optional.ofNullable(testo(radice, "non_assegnato")).orElse(""));
        for (JsonNode n : radice.path("gruppi")) {
            String codice = testo(n, "codice");
            String t = testo(n, "testo");
            if (t == null) {
                continue;
            }
            RapportinoDto.Gruppo g = codice == null ? null : codici.get(codice.strip().toUpperCase());
            if (g == null) {
                senzaGruppo.append(senzaGruppo.isEmpty() ? "" : "\n").append(t);
                continue;
            }
            boolean certo = n.path("certo").asBoolean(false);
            RaccontoDto.Parte prima = parti.get(codice);
            parti.put(codice, prima == null ? new RaccontoDto.Parte(g.kind(), g.key(), g.label(), t, !certo)
                    : new RaccontoDto.Parte(g.kind(), g.key(), g.label(), prima.text() + "\n" + t,
                            prima.uncertain() || !certo));
        }
        return new RaccontoDto.Proposta(List.copyOf(parti.values()), testo(radice, "note"),
                senzaGruppo.isEmpty() ? null : senzaGruppo.toString());
    }

    private Racconto leggibile(UUID tenantId, UUID id, String utente) {
        return transazione.execute(s -> repository.findByIdAndTenantId(id, tenantId)
                .filter(r -> !r.isDeleted())
                .filter(r -> ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(r.getSiteId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Racconto non trovato")));
    }

    private boolean iaDisponibile() {
        return !"none".equals(provider.name()) && abilitazioni.hasFeature(Funzionalita.AI_ASSISTANT);
    }

    private void stato(UUID tenantId, UUID id, String stato, String errore) {
        transazione.executeWithoutResult(s -> repository.stato(tenantId, id, stato, errore));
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
        return s.isEmpty() ? null : (s.length() > 4000 ? s.substring(0, 4000) : s);
    }
}
