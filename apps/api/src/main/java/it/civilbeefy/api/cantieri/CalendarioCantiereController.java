package it.civilbeefy.api.cantieri;

import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Calendario lavorativo del Gantt (voce 1.10c): consultazione con {@code gantt-diagramma:view}, modifica con {@code :edit}. */
@RestController
@RequestMapping("/api/site-calendars")
public class CalendarioCantiereController {

    private final CalendarioCantiereService service;

    public CalendarioCantiereController(CalendarioCantiereService service) {
        this.service = service;
    }

    @GetMapping("/{siteId}")
    @PreAuthorize("hasAuthority('gantt-diagramma:view')")
    public CalendarioCantiereDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID siteId) {
        return service.get(siteId, jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{siteId}")
    @PreAuthorize("hasAuthority('gantt-diagramma:edit')")
    public CalendarioCantiereDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID siteId,
                                        @Valid @RequestBody CalendarioCantiereDto.Input input) {
        return service.upsert(siteId, input, jwt.getSubject());
    }
}
