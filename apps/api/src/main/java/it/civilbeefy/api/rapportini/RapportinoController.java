package it.civilbeefy.api.rapportini;

import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import it.civilbeefy.api.condiviso.VersioneAttesa;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Rapportini (voce 1.13a): rapportino del giorno, archivio e lavorazioni per gruppo. Le scritture sono upsert
 * idempotenti ({@code PUT /{id}}), compatibili con il reinvio dalla outbox.
 */
@RestController
public class RapportinoController {

    private final RapportinoService service;

    public RapportinoController(RapportinoService service) {
        this.service = service;
    }

    /** Rapportino di un cantiere in un giorno, con i presenti dalle ore. */
    @GetMapping("/api/daily-reports/day")
    @PreAuthorize("hasAuthority('rapportini-giorno:view')")
    public RapportinoDto.Giorno day(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
                                    @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.giorno(siteId, date, jwt.getSubject());
    }

    /** Archivio di un cantiere (predefinito: gli ultimi sette giorni). */
    @GetMapping("/api/daily-reports")
    @PreAuthorize("hasAnyAuthority('rapportini-giorno:view', 'rapportini-archivio:view')")
    public RapportinoDto.Archivio archive(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
                                          @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                          @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.archivio(siteId, from, to, jwt.getSubject());
    }

    /**
     * Meteo, note, chiusura e riapertura. Con {@code If-Match} (la versione da cui il client è partito) una modifica
     * fatta su una copia vecchia risponde 409 con lo stato attuale, invece di sovrascrivere quella di un altro.
     */
    @PutMapping("/api/daily-reports/{id}")
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public RapportinoDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                                @Valid @RequestBody RapportinoDto.Input input) {
        return service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch), jwt.getSubject());
    }

    /** Lavorazioni di un gruppo (squadra, persona o ditta). */
    @PutMapping("/api/daily-report-works/{id}")
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public RapportinoDto.Lavorazione upsertWork(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                                @Valid @RequestBody RapportinoDto.LavorazioneInput input) {
        return service.upsertLavorazione(id, input, jwt.getSubject());
    }

    /** «Togli questa ditta»: cancellazione logica, idempotente. */
    @DeleteMapping("/api/daily-report-works/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('rapportini-giorno:edit')")
    public void deleteWork(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.deleteLavorazione(id, jwt.getSubject());
    }
}
