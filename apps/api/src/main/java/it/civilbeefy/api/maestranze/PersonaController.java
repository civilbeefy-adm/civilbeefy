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
 * Elenco personale (voce 1.12a). Contiene il costo orario: si legge solo con {@code maestranze-elenco:view}. Le
 * pagine delle ore (1.12b) avranno un loro endpoint senza costi per operai e caposquadra.
 */
@RestController
@RequestMapping("/api/workers")
public class PersonaController {

    private final PersonaService service;

    public PersonaController(PersonaService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('maestranze-elenco:view')")
    public List<PersonaDto> list(@AuthenticationPrincipal Jwt jwt) {
        return service.list(jwt.getSubject());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('maestranze-elenco:view')")
    public PersonaDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.get(id, jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public PersonaDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                             @Valid @RequestBody PersonaDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    /** Cancellazione logica, idempotente. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('maestranze-elenco:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
