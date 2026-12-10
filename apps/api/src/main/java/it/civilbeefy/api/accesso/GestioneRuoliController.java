package it.civilbeefy.api.accesso;

import java.util.List;

import it.civilbeefy.api.accesso.GestioneRuoliDtos.AssegnazioneDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.NuovoRuoloInput;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.PermessoConcedibileDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloInput;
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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Ruoli e assegnazioni dell'azienda del chiamante (ADR 0035, sezione 9): solo chi ha {@code roles:manage}, che
 * per impostazione è solo il ruolo di sistema. Le regole (nessuna escalation, ultimo titolare, piano) stanno in
 * {@link GestioneRuoliService}.
 */
@RestController
@RequestMapping("/api/roles")
@PreAuthorize("hasAuthority('roles:manage')")
public class GestioneRuoliController {

    private final GestioneRuoliService service;

    public GestioneRuoliController(GestioneRuoliService service) {
        this.service = service;
    }

    @GetMapping
    public List<RuoloDto> list() {
        return service.elenca();
    }

    /** Permessi del catalogo con l'indicazione se chi chiama può concederli ora. */
    @GetMapping("/permissions")
    public List<PermessoConcedibileDto> permissions(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.permessiConcedibili(attore(jwt, auth));
    }

    @GetMapping("/assignments")
    public List<AssegnazioneDto> assignments() {
        return service.assegnazioni();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public RuoloDto create(@Valid @RequestBody NuovoRuoloInput input, @AuthenticationPrincipal Jwt jwt,
            Authentication auth) {
        return service.crea(input, attore(jwt, auth));
    }

    /** Sostituisce la gerarchia dei ruoli: i codici per livello, dal più alto al più basso. */
    @PutMapping("/hierarchy")
    public List<RuoloDto> hierarchy(@Valid @RequestBody GestioneRuoliDtos.GerarchiaInput input,
            @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.impostaGerarchia(input, attore(jwt, auth));
    }

    @PutMapping("/{code}")
    public RuoloDto update(@PathVariable String code, @Valid @RequestBody RuoloInput input,
            @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.modifica(code, input, attore(jwt, auth));
    }

    /** Scelta sulla nuova versione del modello di un ruolo standard personalizzato: applica o ignora (voce 2.8). */
    @PutMapping("/{code}/template-update")
    public RuoloDto decideTemplateUpdate(@PathVariable String code,
            @Valid @RequestBody GestioneRuoliDtos.DecisioneModelloInput input, @AuthenticationPrincipal Jwt jwt,
            Authentication auth) {
        return service.decidiAggiornamento(code, input, attore(jwt, auth));
    }

    @DeleteMapping("/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String code, @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        service.elimina(code, attore(jwt, auth));
    }

    @PutMapping("/{code}/users/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void assign(@PathVariable String code, @PathVariable String userId, @AuthenticationPrincipal Jwt jwt,
            Authentication auth) {
        service.assegna(code, userId, attore(jwt, auth));
    }

    @DeleteMapping("/{code}/users/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unassign(@PathVariable String code, @PathVariable String userId, @AuthenticationPrincipal Jwt jwt,
            Authentication auth) {
        service.togli(code, userId, attore(jwt, auth));
    }

    private static GestioneRuoliService.Attore attore(Jwt jwt, Authentication auth) {
        return new GestioneRuoliService.Attore(jwt.getSubject(),
                auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).toList());
    }
}
