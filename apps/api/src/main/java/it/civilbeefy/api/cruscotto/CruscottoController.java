package it.civilbeefy.api.cruscotto;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import it.civilbeefy.api.cruscotto.CruscottoDto.CostiOperativi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Numeri;
import it.civilbeefy.api.cruscotto.CruscottoDto.Oggi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Presenze;
import it.civilbeefy.api.cruscotto.CruscottoDto.RapportinoOggi;
import it.civilbeefy.api.cruscotto.CruscottoDto.Scadenza;
import it.civilbeefy.api.cruscotto.CruscottoDto.Segnalazioni;
import it.civilbeefy.api.cruscotto.CruscottoDto.StatoCantieri;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Blocchi della Dashboard con i numeri veri (voce 1.8d): un endpoint di sola lettura per blocco, con il permesso del
 * blocco e l'ambito dei cantieri dell'utente. Importi e costi solo con {@code home-numeri:view} e
 * {@code home-costi:view}.
 */
@RestController
@RequestMapping("/api/dashboard")
public class CruscottoController {

    private final CruscottoService service;

    public CruscottoController(CruscottoService service) {
        this.service = service;
    }

    /** «Operativa di oggi»: per tutti; ogni conteggio c'è solo con il permesso della sua pagina. */
    @GetMapping("/today")
    @PreAuthorize("isAuthenticated()")
    public Oggi today(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.oggi(jwt.getSubject(), permessi(auth));
    }

    @GetMapping("/daily-reports-today")
    @PreAuthorize("hasAuthority('rapportini-giorno:view')")
    public List<RapportinoOggi> dailyReportsToday(@AuthenticationPrincipal Jwt jwt) {
        return service.rapportiniDiOggi(jwt.getSubject());
    }

    @GetMapping("/attendance")
    @PreAuthorize("hasAuthority('maestranze-personale:view')")
    public Presenze attendance(@AuthenticationPrincipal Jwt jwt) {
        return service.presenze(jwt.getSubject());
    }

    @GetMapping("/deadlines")
    @PreAuthorize("hasAnyAuthority('attrezzature-parco:view', 'attrezzature-inventario:view', "
            + "'attrezzature-noleggi:view')")
    public List<Scadenza> deadlines(@AuthenticationPrincipal Jwt jwt) {
        return service.scadenze(jwt.getSubject());
    }

    @GetMapping("/equipment-reports")
    @PreAuthorize("hasAuthority('attrezzature-segnalazioni:edit')")
    public Segnalazioni equipmentReports(@AuthenticationPrincipal Jwt jwt) {
        return service.segnalazioni(jwt.getSubject());
    }

    /** Semaforo: i livelli a chi vede l'elenco cantieri, i numeri dei costi solo con {@code home-costi:view}. */
    @GetMapping("/sites-status")
    @PreAuthorize("hasAuthority('cantieri-elenco:view')")
    public StatoCantieri sitesStatus(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return service.statoCantieri(jwt.getSubject(), permessi(auth).contains(Permessi.COSTI_VIEW));
    }

    @GetMapping("/numbers")
    @PreAuthorize("hasAuthority('home-numeri:view')")
    public Numeri numbers(@AuthenticationPrincipal Jwt jwt) {
        return service.numeri(jwt.getSubject());
    }

    @GetMapping("/operating-costs")
    @PreAuthorize("hasAuthority('home-costi:view')")
    public CostiOperativi operatingCosts(@AuthenticationPrincipal Jwt jwt,
                                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.costiOperativi(jwt.getSubject(), from, to);
    }

    private static Set<String> permessi(Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).collect(Collectors.toSet());
    }
}
