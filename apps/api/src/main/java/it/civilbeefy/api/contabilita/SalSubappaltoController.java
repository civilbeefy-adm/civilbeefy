package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.VersioneAttesa;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contabilità passiva, SAL dei subappaltatori (voce 1.17b). Conferma, sblocco e pagamento viaggiano nello stesso
 * {@code PUT} (campi {@code status} e {@code paidOn}), così passano dalla outbox come ogni altra scrittura.
 */
@RestController
@RequestMapping("/api/subcontract-sals")
public class SalSubappaltoController {

    private final SalSubappaltoService service;

    public SalSubappaltoController(SalSubappaltoService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('contabilita-passiva:view')")
    public List<SalSubappaltoDto> list(@AuthenticationPrincipal Jwt jwt,
                                       @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('contabilita-passiva:edit')")
    public SalSubappaltoDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                                   @Valid @RequestBody SalSubappaltoDto.Input input) {
        return service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch),
                new SalSubappaltoService.Autore(jwt.getSubject(), jwt.getClaimAsString("name")),
                VerificheContabilita.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('contabilita-passiva:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
