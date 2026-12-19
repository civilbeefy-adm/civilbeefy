package it.civilbeefy.api.fornitori;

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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Richieste di offerta e la loro storia (voce 1.18b): le regole su chi fa cosa e quando stanno nel servizio. Si scrive
 * con {@code PUT} idempotenti, compatibili con il reinvio dalla coda offline.
 */
@RestController
public class RichiestaOffertaController {

    private final RichiestaOffertaService service;

    public RichiestaOffertaController(RichiestaOffertaService service) {
        this.service = service;
    }

    @GetMapping("/api/quote-requests")
    @PreAuthorize("hasAnyAuthority('fornitori-offerte:view', 'fornitori-offerte:edit', 'quote-requests:manage')")
    public List<RichiestaOffertaDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.elenco(jwt.getSubject(), permessi(auth));
    }

    @PutMapping("/api/quote-requests/{id}")
    @PreAuthorize("hasAnyAuthority('fornitori-offerte:edit', 'quote-requests:manage')")
    public RichiestaOffertaDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                      @Valid @RequestBody RichiestaOffertaDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), jwt.getClaimAsString("name"), permessi(auth));
    }

    @DeleteMapping("/api/quote-requests/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('quote-requests:manage')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    /** Messaggi e passaggi di stato delle richieste che l'utente vede. */
    @GetMapping("/api/quote-request-events")
    @PreAuthorize("hasAnyAuthority('fornitori-offerte:view', 'fornitori-offerte:edit', 'quote-requests:manage')")
    public List<EventoRichiestaDto> events(@AuthenticationPrincipal Jwt jwt) {
        return service.storia(jwt.getSubject());
    }

    /** Un messaggio nuovo: idempotente, non si modifica. */
    @PutMapping("/api/quote-request-events/{id}")
    @PreAuthorize("hasAnyAuthority('fornitori-offerte:edit', 'quote-requests:manage')")
    public EventoRichiestaDto message(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                      @Valid @RequestBody EventoRichiestaDto.Input input) {
        return service.messaggio(id, input, jwt.getSubject(), jwt.getClaimAsString("name"), permessi(auth));
    }

    private static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
