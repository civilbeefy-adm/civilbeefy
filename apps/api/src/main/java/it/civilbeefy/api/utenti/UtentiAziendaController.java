package it.civilbeefy.api.utenti;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.GestioneRuoliService;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.AggiornamentoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.DettaglioImportazione;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.Importazione;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.ImportazioneInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.EsitoInvito;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.InvitoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RichiestaSuggerimento;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoloDisponibile;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.SuggerimentoMappatura;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.UtenteElenco;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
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
    private final SuggerimentoImportazioneService suggerimenti;
    private final ImportazioneUtentiService importazioni;

    public UtentiAziendaController(UtentiAziendaService service, SuggerimentoImportazioneService suggerimenti,
                                   ImportazioneUtentiService importazioni) {
        this.service = service;
        this.suggerimenti = suggerimenti;
        this.importazioni = importazioni;
    }

    @GetMapping
    public List<UtenteElenco> list() {
        return service.list();
    }

    @GetMapping("/roles")
    public List<RuoloDisponibile> roles() {
        return service.roles();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public EsitoInvito invite(@Valid @RequestBody InvitoInput input, @AuthenticationPrincipal Jwt jwt,
                              Authentication auth) {
        return service.invite(input, attore(jwt, auth), name(jwt));
    }

    /** Propone l'associazione delle colonne di un file da importare (assistente AI); non crea né modifica nulla. */
    @PostMapping("/import/suggest-mapping")
    public SuggerimentoMappatura suggerisciMappatura(@Valid @RequestBody RichiestaSuggerimento input,
                                                     @AuthenticationPrincipal Jwt jwt) {
        return suggerimenti.suggerisci(jwt.getSubject(), input);
    }

    /**
     * Avvia l'importazione da file in background (voce 2.11c): risponde subito con lo stato; gli utenti si creano
     * senza email d'invito e l'esito di ogni riga si legge nello storico.
     */
    @PostMapping("/imports")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Importazione avviaImportazione(@Valid @RequestBody ImportazioneInput input,
                                          @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return importazioni.avvia(input, attore(jwt, auth), name(jwt));
    }

    /** Storico delle importazioni dell'azienda, dalla più recente (le ultime 50). */
    @GetMapping("/imports")
    public List<Importazione> importazioni() {
        return importazioni.elenco();
    }

    @GetMapping("/imports/{id}")
    public DettaglioImportazione importazione(@PathVariable UUID id) {
        return importazioni.dettaglio(id);
    }

    /** Crea le schede persona mancanti degli utenti operaio, caposquadra e subappaltatore (idempotente). */
    @PostMapping("/allinea-persone")
    @PreAuthorize("hasAnyAuthority('users:manage', 'maestranze-elenco:edit')")
    public java.util.Map<String, Integer> allineaPersone(@AuthenticationPrincipal Jwt jwt) {
        return java.util.Map.of("create", service.allineaPersone(jwt.getSubject()));
    }

    @PutMapping("/{id}")
    public UtenteTenant update(@PathVariable String id, @Valid @RequestBody AggiornamentoInput update,
                               @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.update(id, update, attore(jwt, auth), name(jwt));
    }

    @PostMapping("/{id}/invite")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reinvite(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
        service.reinvite(id, jwt.getSubject(), name(jwt));
    }

    private static GestioneRuoliService.Attore attore(Jwt jwt, Authentication auth) {
        return new GestioneRuoliService.Attore(jwt.getSubject(),
                auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).toList());
    }

    private static String name(Jwt jwt) {
        String name = jwt.getClaimAsString("preferred_username");
        return name != null ? name : jwt.getSubject();
    }
}
