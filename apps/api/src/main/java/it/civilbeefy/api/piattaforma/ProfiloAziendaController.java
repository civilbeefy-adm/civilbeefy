package it.civilbeefy.api.piattaforma;

import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.ConfermaLogo;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.ProfiloAziendaDto;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.RichiestaCaricamentoLogo;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.UrlCaricamentoLogo;
import it.civilbeefy.api.piattaforma.ProfiloAziendaService.TipoLogo;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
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
        return service.update(input, jwt.getSubject(), nome(jwt));
    }

    /** URL firmato per caricare il logo {@code vertical} o {@code horizontal} direttamente nell'archivio. */
    @PostMapping("/logos/{tipo}/upload-url")
    public UrlCaricamentoLogo uploadUrl(@PathVariable String tipo, @Valid @RequestBody RichiestaCaricamentoLogo input) {
        return service.urlCaricamentoLogo(TipoLogo.daPercorso(tipo), input);
    }

    /** Dopo il caricamento: il file con questa chiave diventa il logo dell'azienda. */
    @PutMapping("/logos/{tipo}")
    public ProfiloAziendaDto confermaLogo(@PathVariable String tipo, @Valid @RequestBody ConfermaLogo input,
                                          @AuthenticationPrincipal Jwt jwt) {
        return service.confermaLogo(TipoLogo.daPercorso(tipo), input.key(), jwt.getSubject(), nome(jwt));
    }

    @DeleteMapping("/logos/{tipo}")
    public ProfiloAziendaDto rimuoviLogo(@PathVariable String tipo, @AuthenticationPrincipal Jwt jwt) {
        return service.confermaLogo(TipoLogo.daPercorso(tipo), null, jwt.getSubject(), nome(jwt));
    }

    private static String nome(Jwt jwt) {
        String name = jwt.getClaimAsString("name");
        return name != null ? name : jwt.getClaimAsString("preferred_username");
    }
}
