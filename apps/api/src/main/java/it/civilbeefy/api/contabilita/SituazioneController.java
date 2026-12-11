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
 * Situazione del cantiere «a tutto il…» (voce 1.17d). Conferma e sblocco viaggiano nello stesso {@code PUT} (campo
 * {@code status}), così passano dalla outbox come ogni altra scrittura; alla conferma il server fotografa i numeri.
 */
@RestController
@RequestMapping("/api/site-statements")
public class SituazioneController {

    private final SituazioneService service;

    public SituazioneController(SituazioneService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('contabilita-situazione:view')")
    public List<SituazioneDto> list(@AuthenticationPrincipal Jwt jwt,
                                       @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('contabilita-situazione:edit')")
    public SituazioneDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                                   @Valid @RequestBody SituazioneDto.Input input) {
        return service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch),
                new SituazioneService.Autore(jwt.getSubject(), jwt.getClaimAsString("name")),
                VerificheContabilita.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('contabilita-situazione:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
