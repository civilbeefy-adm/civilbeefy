package it.civilbeefy.api.maestranze;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Squadre di cantiere (voce 1.12m). Si gestiscono con i permessi dell'elenco personale: di default le modifica il
 * capocantiere (decisione di Alex, 14/12/2026). Le squadre non contengono costi.
 */
@RestController
@RequestMapping("/api")
public class SquadraController {

    private final SquadraService service;

    public SquadraController(SquadraService service) {
        this.service = service;
    }

    @GetMapping("/squads")
    @PreAuthorize("hasAuthority('maestranze-elenco:view')")
    public List<SquadraDto> list(@AuthenticationPrincipal Jwt jwt) {
        return service.list(jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/squads/{id}")
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public SquadraDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                             @Valid @RequestBody SquadraDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    @DeleteMapping("/squads/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    @GetMapping("/squad-members")
    @PreAuthorize("hasAuthority('maestranze-elenco:view')")
    public List<MembroSquadraDto> listMembri(@AuthenticationPrincipal Jwt jwt) {
        return service.listMembri(jwt.getSubject());
    }

    @PutMapping("/squad-members/{id}")
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public MembroSquadraDto upsertMembro(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                         @Valid @RequestBody MembroSquadraDto.Input input) {
        return service.upsertMembro(id, input, jwt.getSubject());
    }

    @DeleteMapping("/squad-members/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public void deleteMembro(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.deleteMembro(id, jwt.getSubject());
    }
}
