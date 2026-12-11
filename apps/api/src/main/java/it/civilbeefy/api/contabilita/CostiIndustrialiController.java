package it.civilbeefy.api.contabilita;

import java.time.LocalDate;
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

/** Costi industriali calcolati di un cantiere in un periodo (voce 1.17a): sola lettura. */
@RestController
@RequestMapping("/api/accounting")
public class CostiIndustrialiController {

    private final CostiIndustrialiService service;

    public CostiIndustrialiController(CostiIndustrialiService service) {
        this.service = service;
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
}
