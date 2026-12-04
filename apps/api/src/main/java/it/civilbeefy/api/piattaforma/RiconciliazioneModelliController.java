package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.RiconciliatoreModelli.Rapporto;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Riconciliazione dei modelli di ruolo su richiesta (ADR 0035, voce 2.8), solo console. Senza {@code apply=true}
 * è un'anteprima che non scrive nulla.
 */
@RestController
@RequestMapping("/api/platform")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class RiconciliazioneModelliController {

    private final RiconciliazioneModelliService servizio;

    public RiconciliazioneModelliController(RiconciliazioneModelliService servizio) {
        this.servizio = servizio;
    }

    @PostMapping("/tenants/{id}/roles/reconcile")
    public Rapporto azienda(@PathVariable UUID id, @RequestParam(defaultValue = "false") boolean apply,
            @AuthenticationPrincipal Jwt jwt) {
        return servizio.azienda(id, apply, AmministratorePiattaforma.from(jwt));
    }

    @PostMapping("/roles/reconcile")
    public List<Rapporto> tutte(@RequestParam(defaultValue = "false") boolean apply,
            @AuthenticationPrincipal Jwt jwt) {
        return servizio.tutte(apply, AmministratorePiattaforma.from(jwt));
    }
}
