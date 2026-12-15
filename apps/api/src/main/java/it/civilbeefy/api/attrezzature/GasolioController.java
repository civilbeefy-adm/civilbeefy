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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Registro gasolio (voce 1.16d): cisterne di cantiere ({@code /api/fuel-tanks}) e loro movimenti, carichi e
 * rifornimenti dei mezzi ({@code /api/fuel-movements}).
 */
@RestController
public class GasolioController {

    private static final String LEGGE = "hasAnyAuthority('attrezzature-gasolio:view', 'attrezzature-gasolio:edit', "
            + "'fuel:price')";

    private final GasolioService service;

    public GasolioController(GasolioService service) {
        this.service = service;
    }

    @GetMapping("/api/fuel-tanks")
    @PreAuthorize(LEGGE)
    public List<CisternaDto> cisterne(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId) {
        return service.cisterne(siteId, jwt.getSubject());
    }

    /** Le cisterne le aggiunge chi tiene l'inventario del cantiere (Capocantiere e superiori). */
    @PutMapping("/api/fuel-tanks/{id}")
    @PreAuthorize("hasAuthority('attrezzature-inventario:edit')")
    public CisternaDto salvaCisterna(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                     @Valid @RequestBody CisternaDto.Input input) {
        return service.salvaCisterna(id, input, jwt.getSubject());
    }

    @DeleteMapping("/api/fuel-tanks/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('attrezzature-inventario:edit')")
    public void cancellaCisterna(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.cancellaCisterna(id, jwt.getSubject());
    }

    @GetMapping("/api/fuel-movements")
    @PreAuthorize(LEGGE)
    public List<MovimentoGasolioDto> movimenti(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                               @RequestParam UUID siteId) {
        return service.movimenti(siteId, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }

    /**
     * Upsert idempotente; con il solo {@code fuel:price} corregge litri e prezzo di un carico esistente. Chi ha
     * {@code fuel:correct} corregge anche i carichi che hanno già il prezzo (il servizio decide riga per riga).
     */
    @PutMapping("/api/fuel-movements/{id}")
    @PreAuthorize("hasAnyAuthority('attrezzature-gasolio:edit', 'fuel:price', 'fuel:correct')")
    public MovimentoGasolioDto salvaMovimento(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                              @PathVariable UUID id,
                                              @Valid @RequestBody MovimentoGasolioDto.Input input) {
        return service.salvaMovimento(id, input, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }

    @DeleteMapping("/api/fuel-movements/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyAuthority('attrezzature-gasolio:edit', 'fuel:price', 'fuel:correct')")
    public void cancellaMovimento(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.cancellaMovimento(id, jwt.getSubject(), AttrezzaturaController.permessi(auth));
    }
}
