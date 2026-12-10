package it.civilbeefy.api.materiali;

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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Materiale usato nei cantieri (voce 1.14c): chi scrive e chi corregge lo decide il servizio. */
@RestController
@RequestMapping("/api/material-movements")
public class MaterialeUsatoController {

    private final MaterialeUsatoService service;

    public MaterialeUsatoController(MaterialeUsatoService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('materiali-usato:view', 'materiali-ddt:view')")
    public List<MovimentoDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                   @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject(), MaterialeController.permessi(auth));
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('materiali-usato:edit', 'materiali-ddt:edit')")
    public MovimentoDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                               @Valid @RequestBody MovimentoDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), MaterialeController.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('materiali-usato:edit', 'materiali-ddt:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject(), MaterialeController.permessi(auth));
    }
}
