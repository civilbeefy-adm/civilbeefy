package it.civilbeefy.api.materiali;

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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Elenco materiali (voce 1.14a). Lo leggono anche i DDT (per abbinare le righe), senza i costi. */
@RestController
@RequestMapping("/api/materials")
public class MaterialeController {

    private final MaterialeService service;

    public MaterialeController(MaterialeService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('materiali-elenco:view', 'materiali-ddt:view', 'materiali-usato:view')")
    public List<MaterialeDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                   @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject(), permessi(auth));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('materiali-elenco:edit')")
    public MaterialeDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                               @Valid @RequestBody MaterialeDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('materiali-elenco:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.cancella(id, jwt.getSubject());
    }

    static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
