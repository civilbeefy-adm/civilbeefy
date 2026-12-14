package it.civilbeefy.api.attrezzature;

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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Attrezzature (voce 1.16a): parco di proprietà, noleggi e acquisti. La lettura serve anche all'inventario di
 * cantiere e alle segnalazioni (senza costi per chi non li vede); chi può scrivere cosa lo decide il servizio in base
 * all'origine dell'attrezzatura.
 */
@RestController
@RequestMapping("/api/equipment")
public class AttrezzaturaController {

    private final AttrezzaturaService service;

    public AttrezzaturaController(AttrezzaturaService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('attrezzature-parco:view', 'attrezzature-inventario:view', "
            + "'attrezzature-noleggi:view', 'attrezzature-segnalazioni:view', 'attrezzature-ore:view', "
            + "'attrezzature-ore:edit', 'rapportini-giorno:view', 'rapportini-giorno:edit')")
    public List<AttrezzaturaDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.elenco(jwt.getSubject(), permessi(auth));
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('attrezzature-parco:edit', 'attrezzature-noleggi:edit')")
    public AttrezzaturaDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                  @Valid @RequestBody AttrezzaturaDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), permessi(auth));
    }

    /** Cancellazione logica, idempotente. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('attrezzature-parco:edit', 'attrezzature-noleggi:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject(), permessi(auth));
    }

    static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
