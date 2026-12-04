package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.RapportoBackfill;
import it.civilbeefy.api.piattaforma.BackfillRuoliService.RisultatoBackfill;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Backfill dei ruoli dal provider di identità al database (ADR 0035, voce 2.4), solo console. Senza
 * {@code apply=true} è un'anteprima che non scrive nulla.
 */
@RestController
@RequestMapping("/api/platform")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class RuoliBackfillController {

    private final BackfillRuoliService backfill;

    public RuoliBackfillController(BackfillRuoliService backfill) {
        this.backfill = backfill;
    }

    @PostMapping("/tenants/{id}/roles/backfill")
    public RapportoBackfill azienda(@PathVariable UUID id, @RequestParam(defaultValue = "false") boolean apply,
            @AuthenticationPrincipal Jwt jwt) {
        return backfill.azienda(id, apply, AmministratorePiattaforma.from(jwt));
    }

    @PostMapping("/roles/backfill")
    public List<RisultatoBackfill> tutte(@RequestParam(defaultValue = "false") boolean apply,
            @AuthenticationPrincipal Jwt jwt) {
        return backfill.tutte(apply, AmministratorePiattaforma.from(jwt));
    }
}
