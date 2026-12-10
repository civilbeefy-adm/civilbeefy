package it.civilbeefy.api.piattaforma;

import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.ProfiloAziendaDto;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Dati anagrafici dell'azienda del chiamante (popup dal nome azienda): solo chi ha {@code company:manage}. */
@RestController
@RequestMapping("/api/company/profile")
@PreAuthorize("hasAuthority('company:manage')")
public class ProfiloAziendaController {

    private final ProfiloAziendaService service;

    public ProfiloAziendaController(ProfiloAziendaService service) {
        this.service = service;
    }

    @GetMapping
    public ProfiloAziendaDto get() {
        return service.get();
    }

    @PutMapping
    public ProfiloAziendaDto update(@Valid @RequestBody ProfiloInput input, @AuthenticationPrincipal Jwt jwt) {
        String name = jwt.getClaimAsString("name");
        if (name == null) {
            name = jwt.getClaimAsString("preferred_username");
        }
        return service.update(input, jwt.getSubject(), name);
    }
}
