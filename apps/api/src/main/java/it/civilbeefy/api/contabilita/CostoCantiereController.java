package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.VersioneAttesa;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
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

/** Costi del cantiere scritti a mano (voce 1.17a): elenco, upsert e cancellazione idempotenti (outbox). */
@RestController
@RequestMapping("/api/site-costs")
public class CostoCantiereController {

    private final CostoCantiereService service;

    public CostoCantiereController(CostoCantiereService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('contabilita-costi:view')")
    public List<CostoCantiereDto> list(@AuthenticationPrincipal Jwt jwt,
                                       @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('contabilita-costi:edit')")
    public CostoCantiereDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                                   @Valid @RequestBody CostoCantiereDto.Input input) {
        return service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch), jwt.getSubject());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('contabilita-costi:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
