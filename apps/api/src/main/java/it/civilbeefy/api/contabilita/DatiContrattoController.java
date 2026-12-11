package it.civilbeefy.api.contabilita;

import java.util.List;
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

/**
 * «Dati del contratto» della Contabilità (voce 1.17a). Li leggono i costi industriali e la passiva (giorni di
 * pagamento); li modifica chi modifica i costi industriali. Il {@code PUT} è idempotente (outbox).
 */
@RestController
@RequestMapping("/api/site-contract-data")
public class DatiContrattoController {

    private final DatiContrattoService service;

    public DatiContrattoController(DatiContrattoService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('contabilita-costi:view', 'contabilita-passiva:view', 'contabilita-attiva:view', "
            + "'contabilita-situazione:view')")
    public List<DatiContrattoDto> list(@AuthenticationPrincipal Jwt jwt) {
        return service.elenco(jwt.getSubject());
    }

    @PutMapping("/{siteId}")
    @PreAuthorize("hasAuthority('contabilita-costi:edit')")
    public DatiContrattoDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID siteId,
                                   @Valid @RequestBody DatiContrattoDto.Input input) {
        return service.salva(siteId, input, jwt.getSubject());
    }
}
