package it.civilbeefy.api.rapportini;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Lista da fare (voce 1.13c): compiti del cantiere ({@code rapportini-lista}) e, per chi lavora, i propri compiti con
 * l'esito ({@code maestranze-ore}). Scritture con upsert idempotenti, compatibili con il reinvio dalla outbox.
 */
@RestController
public class CompitoController {

    private final CompitoService service;

    public CompitoController(CompitoService service) {
        this.service = service;
    }

    /** I compiti di un cantiere per un giorno, più quelli ancora aperti dei giorni prima. */
    @GetMapping("/api/todo-tasks")
    @PreAuthorize("hasAuthority('rapportini-lista:view')")
    public List<CompitoDto> list(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
                                 @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.lista(siteId, date, jwt.getSubject());
    }

    /** I compiti dati all'utente o alla sua squadra (in cima a «Le mie ore»; predefinito: oggi). */
    @GetMapping("/api/todo-tasks/mine")
    @PreAuthorize("hasAuthority('maestranze-ore:view')")
    public CompitoDto.Miei mine(@AuthenticationPrincipal Jwt jwt,
                                @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.miei(date, jwt.getSubject());
    }

    @PutMapping("/api/todo-tasks/{id}")
    @PreAuthorize("hasAuthority('rapportini-lista:edit')")
    public CompitoDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                             @Valid @RequestBody CompitoDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), jwt.getClaimAsString("name"));
    }

    @DeleteMapping("/api/todo-tasks/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('rapportini-lista:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    /** Esito di chi lavora: fatto o non fatto, con una nota (per i compiti di squadra solo il caposquadra). */
    @PutMapping("/api/todo-task-outcomes/{id}")
    @PreAuthorize("hasAuthority('maestranze-ore:edit')")
    public CompitoDto.Esito upsertOutcome(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                          @Valid @RequestBody CompitoDto.EsitoInput input) {
        return service.upsertEsito(id, input, jwt.getSubject());
    }
}
