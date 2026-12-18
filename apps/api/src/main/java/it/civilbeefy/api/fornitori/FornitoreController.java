package it.civilbeefy.api.fornitori;

import java.util.List;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Indagine di mercato (voce 1.18a): elenco unico delle aziende e loro schede. */
@RestController
@RequestMapping("/api/suppliers")
public class FornitoreController {

    private final FornitoreService service;

    public FornitoreController(FornitoreService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('fornitori-indagine:view')")
    public List<FornitoreDto> list(Authentication auth) {
        return service.elenco(auth.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet()));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('fornitori-indagine:edit')")
    public FornitoreDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                               @Valid @RequestBody FornitoreDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('fornitori-indagine:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.cancella(id, jwt.getSubject());
    }
}
