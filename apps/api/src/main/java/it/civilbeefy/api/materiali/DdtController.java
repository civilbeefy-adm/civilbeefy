package it.civilbeefy.api.materiali;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.condiviso.VersioneAttesa;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * DDT dei cantieri (voce 1.14a). Le scritture sono upsert idempotenti ({@code PUT /{id}}) compatibili con la outbox:
 * il DDT viaggia sempre con tutte le sue righe.
 */
@RestController
@RequestMapping("/api/delivery-notes")
public class DdtController {

    private final DdtService service;
    private final LetturaDdtService lettura;

    public DdtController(DdtService service, LetturaDdtService lettura) {
        this.service = service;
        this.lettura = lettura;
    }

    /** Elenco paginato (ADR 0014) dei DDT dei cantieri visibili, dal più recente. */
    @GetMapping
    @PreAuthorize("hasAuthority('materiali-ddt:view')")
    public PaginaDto<DdtDto> list(@AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) UUID siteId,
                                  @RequestParam(required = false) String status,
                                  @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                  @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                                  @RequestParam(required = false) String q,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "50") int size) {
        return service.elenco(siteId, status, from, to, q, page, size, jwt.getSubject());
    }

    /** I DDT caricati da chi chiama, con il cantiere proposto. */
    @GetMapping("/mine")
    @PreAuthorize("hasAuthority('materiali-carica-ddt:view')")
    public DdtDto.Miei mine(@AuthenticationPrincipal Jwt jwt) {
        return service.miei(jwt.getSubject());
    }

    /** Voci WBS di un cantiere, per le righe del DDT. */
    @GetMapping("/wbs")
    @PreAuthorize("hasAnyAuthority('materiali-ddt:view', 'materiali-usato:view')")
    public List<DdtDto.VoceWbs> wbs(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId) {
        return service.wbs(siteId, jwt.getSubject());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('materiali-ddt:view', 'materiali-carica-ddt:view')")
    public DdtDto get(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        return service.leggi(id, jwt.getSubject(), MaterialeController.permessi(auth));
    }

    /**
     * Carica, controlla e conferma. Con {@code If-Match} una modifica partita da una copia vecchia risponde 409 con lo
     * stato attuale, invece di sovrascrivere quella di un altro.
     */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('materiali-ddt:edit', 'materiali-carica-ddt:edit')")
    public DdtDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                         @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                         @Valid @RequestBody DdtDto.Input input) {
        DdtDto salvato = service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch), jwt.getSubject(),
                MaterialeController.permessi(auth));
        // La foto può essere arrivata prima del DDT (invio offline): la lettura con IA parte adesso.
        lettura.avviaSeServe(id, jwt.getSubject());
        return salvato;
    }

    /**
     * «Leggi con IA»: rilegge le foto del DDT da controllare e riempie i campi ancora vuoti. Risponde con il DDT
     * aggiornato; se l'IA non riesce, il motivo è in {@code aiError} e il DDT si compila a mano.
     */
    @PostMapping("/{id}/read")
    @PreAuthorize("hasAuthority('materiali-ddt:edit')")
    public DdtDto read(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        return lettura.leggiOra(id, jwt.getSubject(), MaterialeController.permessi(auth));
    }

    /** Scarta il DDT (e i suoi movimenti): cancellazione logica, idempotente. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('materiali-ddt:edit', 'materiali-carica-ddt:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.cancella(id, jwt.getSubject(), MaterialeController.permessi(auth));
    }
}
