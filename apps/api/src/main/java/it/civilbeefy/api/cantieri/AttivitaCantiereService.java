package it.civilbeefy.api.cantieri;

import java.time.Clock;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Attività del Gantt: filtrate per tenant e per l'ambito dei cantieri dell'utente. */
@Service
public class AttivitaCantiereService {

    private final AttivitaCantiereRepository repository;
    private final CantiereRepository cantieri;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public AttivitaCantiereService(AttivitaCantiereRepository repository, CantiereRepository cantieri,
                                   AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.cantieri = cantieri;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<AttivitaCantiereDto> list(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, siteId, utente);
        return repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByStartDateAscNameAsc(tenantId, siteId)
                .stream().map(AttivitaCantiereDto::from).toList();
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @Transactional
    public AttivitaCantiereDto upsert(UUID id, AttivitaCantiereDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, input.siteId(), utente);
        var at = clock.instant();
        AttivitaCantiere a = repository.findByIdAndTenantId(id, tenantId).orElse(null);
        if (a == null) {
            a = new AttivitaCantiere(id, tenantId, input.siteId(), utente, at);
        } else if (!a.getSiteId().equals(input.siteId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Un'attività non cambia cantiere");
        }
        verificaDipendenze(tenantId, id, input);
        a.aggiorna(input, utente, at);
        return AttivitaCantiereDto.from(repository.saveAndFlush(a));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste o è fuori ambito (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId)
                .filter(a -> ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(a.getSiteId()))
                .ifPresent(a -> a.markDeleted(utente, clock.instant()));
        repository.flush();
    }

    private void verificaAmbito(UUID tenantId, UUID siteId, String utente) {
        // L'ambito «tutti» non verifica l'esistenza: il cantiere deve essere dell'azienda e non cancellato. Senza questo
        // controllo la chiave esterna (che non passa dalla RLS) accetterebbe il cantiere di un'altra azienda.
        boolean esiste = cantieri.findByIdAndTenantId(siteId, tenantId).filter(c -> !c.isDeleted()).isPresent();
        if (!esiste || !ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }

    /** Le precedenti devono essere attività dello stesso cantiere, diverse da questa e senza cicli diretti. */
    private void verificaDipendenze(UUID tenantId, UUID id, AttivitaCantiereDto.Input input) {
        if (input.dependsOn() == null || input.dependsOn().isEmpty()) {
            return;
        }
        Set<UUID> precedenti = new HashSet<>(input.dependsOn());
        if (precedenti.contains(id)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Un'attività non dipende da sé stessa");
        }
        Set<UUID> delCantiere = new HashSet<>();
        for (AttivitaCantiere x : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByStartDateAscNameAsc(
                tenantId, input.siteId())) {
            delCantiere.add(x.getId());
            if (precedenti.contains(x.getId()) && x.getDependsOn().contains(id)) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Dipendenza circolare");
            }
        }
        // Una precedente non ancora arrivata dalla outbox (creata offline nello stesso invio) non è un errore:
        // l'ordine di invio garantisce che esista; una sconosciuta o di un altro cantiere sì.
        precedenti.removeAll(delCantiere);
        for (UUID p : precedenti) {
            if (repository.findByIdAndTenantId(p, tenantId).isPresent()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Dipendenza da un'attività di un altro cantiere o cancellata");
            }
        }
    }
}
