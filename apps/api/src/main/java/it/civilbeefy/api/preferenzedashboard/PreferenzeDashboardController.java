package it.civilbeefy.api.preferenzedashboard;

import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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
 * Preferenze della Dashboard (voce 1.8b). Nessun permesso: basta essere autenticati, e si vede e si scrive solo il
 * proprio dato (il proprietario è il {@code sub} del token).
 */
@RestController
@RequestMapping("/api/dashboard/preferences")
public class PreferenzeDashboardController {

    private final PreferenzeDashboardService service;

    public PreferenzeDashboardController(PreferenzeDashboardService service) {
        this.service = service;
    }

    /** Le proprie preferenze; {@code 204} senza corpo se l'utente non ne ha (si usa la disposizione predefinita). */
    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<PreferenzeDashboardDto> mine(@AuthenticationPrincipal Jwt jwt) {
        return service.mine(jwt.getSubject()).map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("isAuthenticated()")
    public PreferenzeDashboardDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                         @Valid @RequestBody PreferenzeDashboardDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("isAuthenticated()")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
