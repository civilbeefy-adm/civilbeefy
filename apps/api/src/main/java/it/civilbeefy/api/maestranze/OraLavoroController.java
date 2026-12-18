package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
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

/**
 * Ore del giorno (voci 1.12b-c). Le letture non contengono costi, tranne {@code /costs} (voce 1.12h); chi può
 * scrivere quali campi lo decide {@link OraLavoroService} in base al ruolo dichiarato nella richiesta e ai
 * permessi dell'utente.
 */
@RestController
@RequestMapping("/api/work-hours")
public class OraLavoroController {

    private final OraLavoroService service;

    public OraLavoroController(OraLavoroService service) {
        this.service = service;
    }

    /** Le ore dell'operaio, con i nomi dei compagni di squadra: da {@code from} a {@code to} (predefinito: oggi). */
    @GetMapping("/mine")
    @PreAuthorize("hasAuthority('maestranze-ore:view')")
    public OraLavoroDto.Vista mine(@AuthenticationPrincipal Jwt jwt,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.mie(from, to, jwt.getSubject());
    }

    /** Le ore della squadra del caposquadra. */
    @GetMapping("/team")
    @PreAuthorize("hasAuthority('maestranze-squadra:view')")
    public OraLavoroDto.Vista team(@AuthenticationPrincipal Jwt jwt,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.squadra(from, to, jwt.getSubject());
    }

    /** Tabella del cantiere per il capocantiere (personale della ditta e/o subappalto e cottimo). */
    @GetMapping
    @PreAuthorize("hasAnyAuthority('maestranze-personale:view', 'maestranze-subappalto:view')")
    public OraLavoroDto.Vista site(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                   @RequestParam UUID siteId,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                   @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.cantiere(siteId, from, to, jwt.getSubject(), permessi(auth));
    }

    /** Numero delle righe di subappalto e cottimo da verificare (pallino del menu, voce 1.12f). */
    @GetMapping("/to-verify/count")
    @PreAuthorize("hasAuthority('maestranze-subappalto:view')")
    public ConteggioDaVerificare toVerifyCount(@AuthenticationPrincipal Jwt jwt) {
        return service.daVerificare(jwt.getSubject());
    }

    /**
     * Costo delle ore del cantiere nel periodo (voce 1.12h, riepilogo della settimana): contiene il costo orario, quindi
     * solo per chi vede l'elenco personale (Manager, Amministrativo, Proprietà e Capocantiere nei modelli standard).
     */
    @GetMapping("/costs")
    @PreAuthorize("hasAuthority('maestranze-elenco:view')")
    public CostoOreDto costs(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.costi(siteId, from, to, jwt.getSubject());
    }

    /** Righe da verificare e, se ce ne sono, giorno e cantiere della più vecchia (link della dashboard, voce 4.8). */
    public record ConteggioDaVerificare(long count, LocalDate firstDate, UUID firstSiteId) {
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('maestranze-ore:edit', 'maestranze-squadra:edit', 'maestranze-personale:edit', "
            + "'maestranze-subappalto:edit')")
    public OraLavoroDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                               @Valid @RequestBody OraLavoroDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), permessi(auth));
    }

    /** Cancellazione logica, idempotente (solo capocantiere). */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('maestranze-personale:edit', 'maestranze-subappalto:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject(), permessi(auth));
    }

    private static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
