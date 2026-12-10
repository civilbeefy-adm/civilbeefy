package it.civilbeefy.api.attrezzature;

import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Carico e rilascio delle attrezzature del parco sui cantieri (voce 1.16a, inventario di cantiere). Si rilascia con
 * quantità 0: niente {@code DELETE}, così la outbox invia sempre la quantità voluta.
 */
@RestController
@RequestMapping("/api/equipment-assignments")
public class AssegnazioneController {

    private final AttrezzaturaService service;

    public AssegnazioneController(AttrezzaturaService service) {
        this.service = service;
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('attrezzature-inventario:edit')")
    public AssegnazioneDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                  @Valid @RequestBody AssegnazioneDto.Input input) {
        return service.carica(id, input, jwt.getSubject());
    }
}
