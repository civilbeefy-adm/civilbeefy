package it.civilbeefy.api.contabilita;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Calcoli della Contabilità, sola lettura: costi industriali (voce 1.17a) e numeri della situazione (1.17d). */
@RestController
@RequestMapping("/api/accounting")
public class CostiIndustrialiController {

    private final CostiIndustrialiService service;
    private final FigureSituazioneService figure;

    public CostiIndustrialiController(CostiIndustrialiService service, FigureSituazioneService figure) {
        this.service = service;
        this.figure = figure;
    }

    @GetMapping("/industrial-costs")
    @PreAuthorize("hasAuthority('contabilita-costi:view')")
    public CostiIndustrialiDto industrialCosts(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        if (from != null && to != null && to.isBefore(from)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "La fine del periodo è prima dell'inizio");
        }
        return service.calcola(siteId, from, to, jwt.getSubject());
    }

    /**
     * Numeri automatici della situazione «a tutto il…» (voce 1.17d): A1, A4 e P1 fino alla data, con P1 anche fino al
     * 31/12 degli anni di confine delle spese generali per periodo ({@code years}).
     */
    @GetMapping("/statement-figures")
    @PreAuthorize("hasAuthority('contabilita-situazione:view')")
    public FigureSituazioneDto statementFigures(@AuthenticationPrincipal Jwt jwt, @RequestParam UUID siteId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf,
            @RequestParam(required = false) List<Integer> years) {
        List<Integer> anni = years == null ? List.of() : years;
        if (anni.size() > 10 || anni.stream().anyMatch(a -> a == null || a < 1990 || a > 2200)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Anni dei periodi non validi");
        }
        return figure.calcola(siteId, asOf, anni, jwt.getSubject());
    }
}
