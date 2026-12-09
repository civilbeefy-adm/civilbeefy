package it.civilbeefy.api.maestranze;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Elenco personale dell'azienda (voce 1.12a): ogni operazione è filtrata per tenant. */
@Service
public class PersonaService {

    private final PersonaRepository repository;
    private final Clock clock;

    public PersonaService(PersonaRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<PersonaDto> list() {
        UUID tenantId = ContestoTenant.require();
        return repository.findByTenantIdAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(tenantId).stream()
                .map(PersonaDto::from).toList();
    }

    @Transactional(readOnly = true)
    public PersonaDto get(UUID id) {
        UUID tenantId = ContestoTenant.require();
        return repository.findByIdAndTenantId(id, tenantId).filter(p -> !p.isDeleted()).map(PersonaDto::from)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Persona non trovata"));
    }

    /**
     * Upsert idempotente. Il cantiere e il caposquadra devono essere di questa azienda (le chiavi esterne non
     * applicano la RLS, quindi si verifica qui); un utente si collega a una sola persona.
     */
    @Transactional
    public PersonaDto upsert(UUID id, PersonaDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        if (input.siteId() != null && input.active() && !repository.esisteCantiere(tenantId, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
        if (input.teamLeaderId() != null && (input.teamLeaderId().equals(id)
                || !repository.existsByTenantIdAndIdAndTeamLeaderTrueAndDeletedAtIsNull(tenantId, input.teamLeaderId()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Caposquadra non valido");
        }
        if (input.userId() != null && !input.userId().isBlank()
                && repository.existsByTenantIdAndUserIdAndDeletedAtIsNullAndIdNot(tenantId, input.userId().strip(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questo utente è già collegato a un'altra persona");
        }
        var at = clock.instant();
        Persona p = repository.findByIdAndTenantId(id, tenantId).orElseGet(() -> new Persona(id, tenantId, utente, at));
        p.aggiorna(input, utente, at);
        return PersonaDto.from(repository.saveAndFlush(p));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).ifPresent(p -> p.markDeleted(utente, clock.instant()));
        repository.flush();
    }
}
