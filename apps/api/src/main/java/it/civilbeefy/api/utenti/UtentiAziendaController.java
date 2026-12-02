package it.civilbeefy.api.utenti;

import java.util.List;

import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.AggiornamentoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.EsitoInvito;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.InvitoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoliDisponibili;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Utenti dell'azienda del chiamante: solo chi ha {@code users:manage} (l'amministratore dell'azienda). */
@RestController
@RequestMapping("/api/users")
@PreAuthorize("hasAuthority('users:manage')")
public class UtentiAziendaController {

    private final UtentiAziendaService service;

    public UtentiAziendaController(UtentiAziendaService service) {
        this.service = service;
    }

    @GetMapping
    public List<UtenteTenant> list() {
        return service.list();
    }

    @GetMapping("/roles")
    public RuoliDisponibili roles() {
        return service.roles();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public EsitoInvito invite(@Valid @RequestBody InvitoInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.invite(input, jwt.getSubject(), name(jwt));
    }

    @PutMapping("/{id}")
    public UtenteTenant update(@PathVariable String id, @Valid @RequestBody AggiornamentoInput update,
                               @AuthenticationPrincipal Jwt jwt) {
        return service.update(id, update, jwt.getSubject(), name(jwt));
    }

    @PostMapping("/{id}/invite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reinvite(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
        service.reinvite(id, jwt.getSubject(), name(jwt));
    }

    private static String name(Jwt jwt) {
        String name = jwt.getClaimAsString("preferred_username");
        return name != null ? name : jwt.getSubject();
    }
}
