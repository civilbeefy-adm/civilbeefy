package it.civilbeefy.api.piattaforma;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.GestioneRuoliDtos;
import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.accesso.ModelliRuolo;
import it.civilbeefy.api.accesso.ModelloRuolo;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoTenant;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoUtente;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AmministratoreDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AuditDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.Catalog;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.ConfermaRimedio;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.EsitoRimedio;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoTenantInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoUtenteInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.ReimpostaPassword;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloInput;
import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ConfermaEliminazione;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoInput;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.SchedaTenantDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.TenantCreatoDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.TenantRiepilogoDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.TenantDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.UtenteConPassword;
import it.civilbeefy.api.identita.UtenteTenant;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * API della console di piattaforma. Raggiungibile solo con un token del realm degli
 * amministratori ({@link PiattaformaSicurezzaConfig}); ogni metodo ripete il controllo.
 */
@RestController
@RequestMapping("/api/platform")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class PiattaformaController {

    private final PiattaformaService service;

    public PiattaformaController(PiattaformaService service) {
        this.service = service;
    }

    @GetMapping("/me")
    public AmministratoreDto me(@AuthenticationPrincipal Jwt jwt) {
        AmministratorePiattaforma admin = AmministratorePiattaforma.from(jwt);
        return new AmministratoreDto(admin.id(), admin.name(), admin.email());
    }

    /** Funzionalità, ruoli (di sistema e modelli standard) e permessi tra cui scegliere nella console. */
    @GetMapping("/catalog")
    public Catalog catalog() {
        return new Catalog(Funzionalita.ALL.stream().sorted().toList(),
                java.util.stream.Stream.concat(java.util.stream.Stream.of(ModelliRuolo.CODICE_SISTEMA),
                        ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice)).toList(),
                Arrays.stream(Permesso.values()).map(Permesso::code).toList());
    }

    @GetMapping("/tenants")
    public PaginaDto<TenantRiepilogoDto> tenants(@RequestParam(defaultValue = "0") int page,
                                                 @RequestParam(defaultValue = "20") int size,
                                                 @RequestParam(required = false) String sort,
                                                 @RequestParam(required = false) String q,
                                                 @RequestParam(required = false) String status) {
        return service.listTenants(page, size, sort, q, status);
    }

    @PostMapping("/tenants")
    @ResponseStatus(HttpStatus.CREATED)
    public TenantCreatoDto createTenant(@Valid @RequestBody NuovoTenantInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.createTenant(input, AmministratorePiattaforma.from(jwt));
    }

    @GetMapping("/tenants/{id}")
    public SchedaTenantDto tenant(@PathVariable UUID id) {
        return service.getScheda(id);
    }

    @PutMapping("/tenants/{id}/profile")
    public ProfiloDto updateProfile(@PathVariable UUID id, @Valid @RequestBody ProfiloInput input,
                                    @AuthenticationPrincipal Jwt jwt) {
        return service.updateProfile(id, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{id}/contacts/{contactId}")
    public List<ContattoDto> saveContact(@PathVariable UUID id, @PathVariable UUID contactId,
                                         @Valid @RequestBody ContattoInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.saveContact(id, contactId, input, AmministratorePiattaforma.from(jwt));
    }

    @DeleteMapping("/tenants/{id}/contacts/{contactId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteContact(@PathVariable UUID id, @PathVariable UUID contactId,
                              @RequestParam(required = false) UUID newPrimary, @AuthenticationPrincipal Jwt jwt) {
        service.deleteContact(id, contactId, newPrimary, AmministratorePiattaforma.from(jwt));
    }

    /** Eliminazione definitiva: solo aziende archiviate, con la ragione sociale nel corpo. Idempotente. */
    @DeleteMapping("/tenants/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTenant(@PathVariable UUID id, @Valid @RequestBody ConfermaEliminazione confirm,
                             @AuthenticationPrincipal Jwt jwt) {
        service.deleteTenant(id, confirm, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{id}")
    public TenantDto updateTenant(@PathVariable UUID id, @Valid @RequestBody AggiornamentoTenant update,
                                  @AuthenticationPrincipal Jwt jwt) {
        return service.updateTenant(id, update, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{id}/license")
    public TenantDto updateLicense(@PathVariable UUID id, @Valid @RequestBody LicenzaInput input,
                                   @AuthenticationPrincipal Jwt jwt) {
        return service.updateLicense(id, input, AmministratorePiattaforma.from(jwt));
    }

    @GetMapping("/tenants/{id}/users")
    public List<UtenteTenant> users(@PathVariable UUID id) {
        return service.listUsers(id);
    }

    @PostMapping("/tenants/{id}/users")
    @ResponseStatus(HttpStatus.CREATED)
    public UtenteConPassword createUser(@PathVariable UUID id, @Valid @RequestBody NuovoUtenteInput input,
                                       @AuthenticationPrincipal Jwt jwt) {
        return service.createUser(id, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{id}/users/{userId}")
    public UtenteTenant updateUser(@PathVariable UUID id, @PathVariable String userId,
                                 @Valid @RequestBody AggiornamentoUtente update, @AuthenticationPrincipal Jwt jwt) {
        return service.updateUser(id, userId, update, AmministratorePiattaforma.from(jwt));
    }

    @PostMapping("/tenants/{id}/users/{userId}/password")
    public ReimpostaPassword resetPassword(@PathVariable UUID id, @PathVariable String userId,
                                       @AuthenticationPrincipal Jwt jwt) {
        return new ReimpostaPassword(service.resetPassword(id, userId, AmministratorePiattaforma.from(jwt)));
    }

    /** Ruoli personalizzati dell'azienda (ADR 0025). */
    @GetMapping("/tenants/{id}/roles")
    public List<RuoloDto> roles(@PathVariable UUID id) {
        return service.listRoles(id);
    }

    /** Crea o sostituisce il ruolo {@code name} (nome breve) con i permessi indicati. */
    @PutMapping("/tenants/{id}/roles/{name}")
    public RuoloDto saveRole(@PathVariable UUID id, @PathVariable String name,
                             @Valid @RequestBody RuoloInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.saveRole(id, name, input, AmministratorePiattaforma.from(jwt));
    }

    /** 409 se il ruolo è ancora assegnato a un utente; ripetibile (204 anche se non esiste più). */
    @DeleteMapping("/tenants/{id}/roles/{name}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteRole(@PathVariable UUID id, @PathVariable String name, @AuthenticationPrincipal Jwt jwt) {
        service.deleteRole(id, name, AmministratorePiattaforma.from(jwt));
    }

    /** Assegnazioni dei ruoli nel database (solo {@code sub} e codici). */
    @GetMapping("/tenants/{id}/roles/assignments")
    public List<GestioneRuoliDtos.AssegnazioneDto> roleAssignments(@PathVariable UUID id) {
        return service.assegnazioniRuoli(id);
    }

    /** Assegna un ruolo dell'azienda (anche standard o di sistema) a un utente; ripetibile. */
    @PutMapping("/tenants/{id}/roles/{code}/users/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void assignRole(@PathVariable UUID id, @PathVariable String code, @PathVariable String userId,
                           @AuthenticationPrincipal Jwt jwt) {
        service.assignRole(id, code, userId, AmministratorePiattaforma.from(jwt));
    }

    /** 409 se è l'ultimo titolare del ruolo di sistema; ripetibile. */
    @DeleteMapping("/tenants/{id}/roles/{code}/users/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unassignRole(@PathVariable UUID id, @PathVariable String code, @PathVariable String userId,
                             @AuthenticationPrincipal Jwt jwt) {
        service.unassignRole(id, code, userId, AmministratorePiattaforma.from(jwt));
    }

    /** Rimedio di emergenza (ADR 0035, sezione 6): ruolo di sistema a un utente dell'azienda, con conferma. */
    @PostMapping("/tenants/{id}/users/{userId}/emergency-owner")
    public EsitoRimedio emergencyOwner(@PathVariable UUID id, @PathVariable String userId,
                                       @Valid @RequestBody ConfermaRimedio confirm, @AuthenticationPrincipal Jwt jwt) {
        return new EsitoRimedio(service.emergencyOwner(id, userId, AmministratorePiattaforma.from(jwt)));
    }

    @GetMapping("/tenants/{id}/audit")
    public List<AuditDto> audit(@PathVariable UUID id) {
        return service.audit(id);
    }
}
