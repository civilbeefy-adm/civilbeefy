package it.civilbeefy.api.cantieri;

import java.time.Clock;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.accesso.RubricaUtentiService;
import it.civilbeefy.api.accesso.UtenteRubrica;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Cantieri dell'azienda: ogni operazione è filtrata per tenant e per ambito dei dati dell'utente. */
@Service
public class CantiereService {

    static final String CREA = "cantieri-elenco:edit";
    static final String MODIFICA_DATI = "cantieri-dati:edit";
    static final String MODIFICA_NOMINE = "cantieri-nomine:edit";
    static final String MODIFICA_CONTATTI = "cantieri-contatti:edit";

    private final CantiereRepository repository;
    private final AmbitiDati ambiti;
    private final Clock clock;
    private final RubricaUtentiService rubrica;

    public CantiereService(CantiereRepository repository, AmbitiDati ambiti, Clock clock,
                           RubricaUtentiService rubrica) {
        this.repository = repository;
        this.ambiti = ambiti;
        this.clock = clock;
        this.rubrica = rubrica;
    }

    /** Persone tra cui scegliere una nomina: solo identificativo e nome, nessun altro dato personale. */
    @Transactional(readOnly = true)
    public List<PersonaScelta> persone() {
        return rubrica.list().stream().map(u -> new PersonaScelta(u.userId(), nomeDi(u))).toList();
    }

    public record PersonaScelta(String id, String name) {
    }

    private static String nomeDi(UtenteRubrica u) {
        return u.name() != null && !u.name().isBlank() ? u.name() : u.username() != null ? u.username() : u.userId();
    }

    @Transactional(readOnly = true)
    public List<CantiereDto> list(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO);
        List<Cantiere> righe = switch (ambito) {
            case AmbitoRisorse.Tutte t -> repository.findByTenantIdAndDeletedAtIsNullOrderByCodeAsc(tenantId);
            case AmbitoRisorse.Insieme i -> i.id().isEmpty() ? List.of()
                    : repository.findByTenantIdAndIdInAndDeletedAtIsNullOrderByCodeAsc(tenantId, i.id());
        };
        return righe.stream().map(CantiereDto::from).toList();
    }

    @Transactional(readOnly = true)
    public CantiereDto get(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        Cantiere c = repository.findByIdAndTenantId(id, tenantId).filter(x -> !x.isDeleted())
                .filter(x -> ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(x.getId()))
                .orElseThrow(CantiereService::nonTrovato);
        return CantiereDto.from(c);
    }

    /**
     * Upsert idempotente. Un cantiere nuovo richiede {@code cantieri-elenco:edit} e la sezione dati; uno esistente
     * si modifica solo nelle sezioni di cui l'utente ha il permesso e solo se rientra nel suo ambito.
     */
    @Transactional
    public CantiereDto upsert(UUID id, CantiereDto.Input input, String utente, Set<String> permessi) {
        UUID tenantId = ContestoTenant.require();
        var at = clock.instant();
        Cantiere c = repository.findByIdAndTenantId(id, tenantId).orElse(null);
        boolean nuovo = c == null;
        if (nuovo) {
            if (!permessi.contains(CREA) || input.dati() == null) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Creazione non consentita");
            }
            c = new Cantiere(id, tenantId, utente, at);
        } else if (!ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(id)) {
            throw nonTrovato();
        }
        if (input.dati() != null) {
            richiedi(permessi, nuovo ? CREA : MODIFICA_DATI);
            String codice = input.dati().code() == null ? "" : input.dati().code().strip();
            if (!codice.isEmpty() && repository.existsByTenantIdAndCodeAndDeletedAtIsNullAndIdNot(tenantId, codice, id)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Esiste già un cantiere con questo codice");
            }
            c.aggiornaDati(input.dati());
        }
        if (input.appointments() != null) {
            richiedi(permessi, MODIFICA_NOMINE);
            Set<String> utenti = rubrica.list().stream().map(UtenteRubrica::userId).collect(Collectors.toSet());
            var nomine = Nomine.normalizza(input.appointments(), utenti);
            c.aggiornaNomine(nomine);
            // Il capocantiere nominato tra gli utenti è anche il responsabile del cantiere (ambito «assegnati»).
            String capo = Nomine.utenteCapocantiere(nomine);
            if (capo != null) {
                c.impostaResponsabile(capo);
            }
        }
        if (input.contacts() != null) {
            richiedi(permessi, MODIFICA_CONTATTI);
            c.aggiornaContatti(PersonaleEsterno.normalizza(input.contacts(), c.getContacts()));
        }
        c.tocca(utente, at);
        return CantiereDto.from(repository.saveAndFlush(c));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste o è fuori ambito (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId)
                .filter(c -> ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(c.getId()))
                .ifPresent(c -> c.markDeleted(utente, clock.instant()));
        repository.flush();
    }

    private static void richiedi(Set<String> permessi, String permesso) {
        if (!permessi.contains(permesso)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Modifica non consentita");
        }
    }

    private static ResponseStatusException nonTrovato() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
    }
}
