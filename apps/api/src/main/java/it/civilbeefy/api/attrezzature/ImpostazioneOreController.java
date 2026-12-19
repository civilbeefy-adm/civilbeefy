package it.civilbeefy.api.attrezzature;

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
 * Come si segnano le ore dei mezzi su un cantiere (voce 1.16l): la legge chi vede o segna le ore; la cambia chi conferma
 * le ore dei mezzi (Capocantiere, Manager e Proprietà nei ruoli standard, decisione di Alex del 19/12/2026).
 */
@RestController
@RequestMapping("/api/equipment-hours-settings")
public class ImpostazioneOreController {

    private final ImpostazioneOreService service;

    public ImpostazioneOreController(ImpostazioneOreService service) {
        this.service = service;
    }

    @GetMapping("/{siteId}")
    @PreAuthorize("hasAnyAuthority('attrezzature-ore:view', 'attrezzature-ore:edit')")
    public ImpostazioneOreDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID siteId) {
        return service.get(siteId, jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{siteId}")
    @PreAuthorize("hasAuthority('equipment-hours:approve')")
    public ImpostazioneOreDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID siteId,
                                     @Valid @RequestBody ImpostazioneOreDto.Input input) {
        return service.upsert(siteId, input, jwt.getSubject());
    }
}
