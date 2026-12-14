package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.economia.EconomiaDtos.CondizioneInput;
import it.civilbeefy.api.economia.EconomiaDtos.EconomiaAziendaDto;
import it.civilbeefy.api.economia.EconomiaDtos.IncassoInput;
import it.civilbeefy.api.economia.EconomiaDtos.RiepilogoPiattaformaDto;
import it.civilbeefy.api.economia.EconomiaDtos.RigaScadenzaDto;
import it.civilbeefy.api.economia.EconomiaDtos.ScadenzaInput;
import it.civilbeefy.api.economia.EconomiaDtos.StatoFatturazioneInput;
import it.civilbeefy.api.economia.EconomiaDtos.StornoInput;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Condizioni economiche e pagamenti (voce 1.5, docs/moduli/condizioni-economiche.md): solo per gli
 * amministratori della piattaforma, mai visibili alle aziende. Condizioni e incassi non si modificano né si
 * cancellano: una variazione è una nuova riga, un errore si annulla con uno storno.
 */
@RestController
@RequestMapping("/api/platform")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class EconomiaController {

    private final EconomiaPiattaformaService service;

    public EconomiaController(EconomiaPiattaformaService service) {
        this.service = service;
    }

    @GetMapping("/tenants/{tenantId}/economics")
    public EconomiaAziendaDto scheda(@PathVariable UUID tenantId) {
        return service.scheda(tenantId);
    }

    @PutMapping("/tenants/{tenantId}/economics/pricing/{id}")
    public EconomiaAziendaDto condizione(@PathVariable UUID tenantId, @PathVariable UUID id,
                                         @Valid @RequestBody CondizioneInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.salvaCondizione(tenantId, id, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{tenantId}/economics/dues/{id}")
    public EconomiaAziendaDto scadenza(@PathVariable UUID tenantId, @PathVariable UUID id,
                                       @Valid @RequestBody ScadenzaInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.salvaScadenza(tenantId, id, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{tenantId}/economics/dues/{dueId}/receipts/{id}")
    public EconomiaAziendaDto incasso(@PathVariable UUID tenantId, @PathVariable UUID dueId, @PathVariable UUID id,
                                      @Valid @RequestBody IncassoInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.registraIncasso(tenantId, dueId, id, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{tenantId}/economics/dues/{dueId}/receipts/{id}/reversal/{reversalId}")
    public EconomiaAziendaDto storno(@PathVariable UUID tenantId, @PathVariable UUID dueId, @PathVariable UUID id,
                                     @PathVariable UUID reversalId, @Valid @RequestBody StornoInput input,
                                     @AuthenticationPrincipal Jwt jwt) {
        return service.storna(tenantId, dueId, id, reversalId, input, AmministratorePiattaforma.from(jwt));
    }

    @PutMapping("/tenants/{tenantId}/economics/billing")
    public EconomiaAziendaDto soglia(@PathVariable UUID tenantId, @Valid @RequestBody StatoFatturazioneInput input,
                                     @AuthenticationPrincipal Jwt jwt) {
        return service.salvaSoglia(tenantId, input, AmministratorePiattaforma.from(jwt));
    }

    /** Genera le scadenze del mese corrente (idempotente): lo fa anche il processo giornaliero (voce 1.5b). */
    @PostMapping("/economics/generate")
    public Map<String, Integer> genera(@AuthenticationPrincipal Jwt jwt) {
        return Map.of("created", service.generaMese(AmministratorePiattaforma.from(jwt)));
    }

    /** Pagina Pagamenti: scadenze di tutte le aziende, per mese di competenza (AAAA-MM) e stato calcolato. */
    @GetMapping("/economics/dues")
    public List<RigaScadenzaDto> scadenze(@RequestParam(required = false) String month,
                                          @RequestParam(required = false) String state) {
        return service.scadenze(month, state);
    }

    @GetMapping("/economics/summary")
    public RiepilogoPiattaformaDto riepilogo(@RequestParam(required = false) String from,
                                             @RequestParam(required = false) String to) {
        return service.riepilogo(from, to);
    }
}
