package it.civilbeefy.api.cantieri;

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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Gantt dei cantieri (voce 1.10): consultazione con {@code gantt-diagramma:view}, modifica con {@code :edit}. */
@RestController
@RequestMapping("/api/site-tasks")
public class AttivitaCantiereController {

    private final AttivitaCantiereService service;

    public AttivitaCantiereController(AttivitaCantiereService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('gantt-diagramma:view')")
    public List<AttivitaCantiereDto> list(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId) {
        return service.list(siteId, jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('gantt-diagramma:edit')")
    public AttivitaCantiereDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                      @Valid @RequestBody AttivitaCantiereDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    /** Cancellazione logica, idempotente. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('gantt-diagramma:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
