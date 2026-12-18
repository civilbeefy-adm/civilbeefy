package it.civilbeefy.api.attrezzature;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.access.prepost.PreAuthorize;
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

/** Ore delle macchine (voce 1.16c): dal registro delle Attrezzature o dal rapportino del giorno. */
@RestController
@RequestMapping("/api/equipment-hours")
public class OraMacchinaController {

    private final OraMacchinaService service;

    public OraMacchinaController(OraMacchinaService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('attrezzature-ore:view', 'attrezzature-ore:edit', 'rapportini-giorno:view', "
            + "'rapportini-giorno:edit')")
    public List<OraMacchinaDto> list(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
                                     @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                     @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.elenco(siteId, from, to, jwt.getSubject());
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('attrezzature-ore:edit', 'rapportini-giorno:edit')")
    public OraMacchinaDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                 @Valid @RequestBody OraMacchinaDto.Input input) {
        return service.upsert(id, input, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('attrezzature-ore:edit', 'rapportini-giorno:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }

    /** Numero delle righe di ore in attesa di conferma (numero rosso sul menu, voce 1.16g). */
    @GetMapping("/to-approve/count")
    @PreAuthorize("hasAuthority('equipment-hours:approve')")
    public Conteggio toApproveCount(@AuthenticationPrincipal Jwt jwt) {
        return new Conteggio(service.daApprovare(jwt.getSubject()));
    }

    /** Solo un numero, per il cerchio rosso sulle voci di menu delle Attrezzature (voce 1.16g). */
    public record Conteggio(long count) {
    }
}
