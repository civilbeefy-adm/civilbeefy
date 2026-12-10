package it.civilbeefy.api.rapportini;

import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Racconti del rapportino (voce 1.13b): registrati o scritti, trascritti e smistati con l'IA. I racconti si leggono
 * con il rapportino del giorno ({@code GET /api/daily-reports/day}).
 */
@RestController
@RequestMapping("/api/daily-report-dictations")
public class RaccontoController {

    private final RaccontoService service;

    public RaccontoController(RaccontoService service) {
        this.service = service;
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public RaccontoDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                              @Valid @RequestBody RaccontoDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), jwt.getClaimAsString("name"));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    /** «Trascrivi di nuovo». */
    @PostMapping("/{id}/transcribe")
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public RaccontoDto transcribe(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.trascriviOra(id, jwt.getSubject());
    }

    /** «Smista tra le ditte»: risponde con la proposta, non scrive nelle lavorazioni. */
    @PostMapping("/{id}/sort")
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public RaccontoDto sort(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                            @Valid @RequestBody(required = false) RaccontoDto.Smista input) {
        return service.smista(id, input, jwt.getSubject());
    }
}
