package it.civilbeefy.api.cantieri;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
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

/** Cantieri (voce 1.9). Il permesso della sezione modificata si verifica nel servizio, sezione per sezione. */
@RestController
@RequestMapping("/api/sites")
public class CantiereController {

    private final CantiereService service;

    public CantiereController(CantiereService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('cantieri-elenco:view')")
    public List<CantiereDto> list(@AuthenticationPrincipal Jwt jwt) {
        return service.list(jwt.getSubject());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('cantieri-elenco:view')")
    public CantiereDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.get(id, jwt.getSubject());
    }

    /** Persone da scegliere per una nomina (id e nome): serve a chi può modificare le nomine o i dati. */
    @GetMapping("/people")
    @PreAuthorize("hasAnyAuthority('cantieri-nomine:edit','cantieri-dati:edit')")
    public List<CantiereService.PersonaScelta> persone() {
        return service.persone();
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('cantieri-elenco:edit','cantieri-dati:edit','cantieri-nomine:edit','cantieri-contatti:edit')")
    public CantiereDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                              @Valid @RequestBody CantiereDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), permessi(auth));
    }

    /** Cancellazione logica, idempotente. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('cantieri-elenco:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    private static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
