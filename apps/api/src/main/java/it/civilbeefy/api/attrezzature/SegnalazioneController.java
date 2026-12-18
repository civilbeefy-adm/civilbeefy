package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Segnalazioni su attrezzature e mezzi (voce 1.16b): le regole di chi scrive cosa stanno nel servizio. */
@RestController
@RequestMapping("/api/equipment-reports")
public class SegnalazioneController {

    private final SegnalazioneService service;

    public SegnalazioneController(SegnalazioneService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('attrezzature-segnalazioni:view', 'attrezzature-segnalazioni:edit')")
    public List<SegnalazioneDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.elenco(jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }

    /** Numero delle segnalazioni nuove, non ancora prese in carico (numero rosso sul menu, voce 1.16g). */
    @GetMapping("/open/count")
    @PreAuthorize("hasAuthority('attrezzature-segnalazioni:edit')")
    public OraMacchinaController.Conteggio openCount(@AuthenticationPrincipal Jwt jwt) {
        return new OraMacchinaController.Conteggio(service.aperte(jwt.getSubject()));
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('attrezzature-segnalazioni:view', 'attrezzature-segnalazioni:edit')")
    public SegnalazioneDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                  @Valid @RequestBody SegnalazioneDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), jwt.getClaimAsString("name"),
                AttrezzaturaController.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('attrezzature-segnalazioni:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }
}
