package it.civilbeefy.api.piattaforma;

import java.util.UUID;

import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.NotificheConsoleDto;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Avvisi della console (es. un'azienda ha cambiato i propri dati). Solo amministratori di piattaforma. */
@RestController
@RequestMapping("/api/platform/notifications")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class NotificheConsoleController {

    private final NotificheConsoleService service;

    public NotificheConsoleController(NotificheConsoleService service) {
        this.service = service;
    }

    @GetMapping
    public NotificheConsoleDto list() {
        return service.elenca();
    }

    @PostMapping("/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void read(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        service.segnaLette(id, AmministratorePiattaforma.from(jwt));
    }

    @PostMapping("/read-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void readAll(@AuthenticationPrincipal Jwt jwt) {
        service.segnaLette(null, AmministratorePiattaforma.from(jwt));
    }
}
