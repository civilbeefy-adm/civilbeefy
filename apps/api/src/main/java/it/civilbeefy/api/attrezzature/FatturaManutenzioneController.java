package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Fatture di manutenzione dei mezzi (voce 1.16e): voce «Fatture manutenzioni» e riga «Manutenzioni» del mezzo. */
@RestController
public class FatturaManutenzioneController {

    private final FatturaManutenzioneService service;
    private final LetturaFatturaManutenzioneService lettura;

    public FatturaManutenzioneController(FatturaManutenzioneService service,
                                         LetturaFatturaManutenzioneService lettura) {
        this.service = service;
        this.lettura = lettura;
    }

    @GetMapping("/api/equipment-maintenance-invoices")
    @PreAuthorize("hasAnyAuthority('fornitori-fatture:view', 'fornitori-fatture:edit')")
    public List<FatturaManutenzioneDto> list() {
        return service.elenco();
    }

    /** Segnalazioni aperte dei mezzi, da collegare a una riga (anche per chi non gestisce le segnalazioni). */
    @GetMapping("/api/equipment-maintenance-invoices/open-reports")
    @PreAuthorize("hasAuthority('fornitori-fatture:edit')")
    public List<FatturaManutenzioneDto.SegnalazioneAperta> openReports() {
        return service.segnalazioniAperte();
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @PutMapping("/api/equipment-maintenance-invoices/{id}")
    @PreAuthorize("hasAuthority('fornitori-fatture:edit')")
    public FatturaManutenzioneDto upsert(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                         @Valid @RequestBody FatturaManutenzioneDto.Input input) {
        return service.upsert(id, input, jwt.getSubject());
    }

    @DeleteMapping("/api/equipment-maintenance-invoices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('fornitori-fatture:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject());
    }

    /** «Carica fattura»: l'IA legge la fattura e risponde con i dati per il modulo, senza salvare. */
    @PostMapping("/api/equipment-maintenance-invoices/read")
    @PreAuthorize("hasAuthority('fornitori-fatture:edit')")
    public LetturaFatturaManutenzioneService.Lettura read(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody LetturaFatturaManutenzioneService.Richiesta richiesta) {
        return lettura.leggi(richiesta, jwt.getSubject());
    }

    /** Riga «Manutenzioni» della scheda del mezzo: per chi vede il parco, senza importi se non ha la voce. */
    @GetMapping("/api/equipment/{id}/maintenance")
    @PreAuthorize("hasAnyAuthority('attrezzature-parco:view', 'attrezzature-parco:edit', "
            + "'attrezzature-inventario:view', 'attrezzature-noleggi:view', 'fornitori-fatture:view', "
            + "'fornitori-fatture:edit')")
    public List<FatturaManutenzioneDto.VoceMezzo> delMezzo(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                                           @PathVariable UUID id) {
        return service.delMezzo(id, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }
}
