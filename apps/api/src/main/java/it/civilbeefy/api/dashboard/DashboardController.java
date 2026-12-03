package it.civilbeefy.api.dashboard;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.UUID;

import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.dashboard.DashboardDtos.CostoDto;
import it.civilbeefy.api.dashboard.DashboardDtos.CostoInput;
import it.civilbeefy.api.dashboard.DashboardDtos.DashboardDto;
import it.civilbeefy.api.piattaforma.AmministratorePiattaforma;
import it.civilbeefy.api.piattaforma.PiattaformaSicurezzaConfig;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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

/** Dashboard clienti e costi. Solo amministratori della piattaforma ({@code /api/platform/**}). */
@RestController
@RequestMapping("/api/platform")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class DashboardController {

    private final DashboardService service;

    public DashboardController(DashboardService service) {
        this.service = service;
    }

    /** {@code period}: month | quarter | year; {@code n}: mese (1-12) o trimestre (1-4). */
    @GetMapping("/dashboard")
    public DashboardDto dashboard(@RequestParam(defaultValue = "month") String period,
                                  @RequestParam(required = false) Integer year,
                                  @RequestParam(defaultValue = "1") int n) {
        return service.dashboard(period, year(year), n);
    }

    @GetMapping("/dashboard/export/clients.csv")
    public ResponseEntity<byte[]> clientsCsv(@RequestParam(defaultValue = "month") String period,
                                             @RequestParam(required = false) Integer year,
                                             @RequestParam(defaultValue = "1") int n,
                                             @AuthenticationPrincipal Jwt jwt) {
        return csv("clienti.csv", service.clientsCsv(period, year(year), n, AmministratorePiattaforma.from(jwt)));
    }

    @GetMapping("/dashboard/export/costs.csv")
    public ResponseEntity<byte[]> costsCsv(@RequestParam(defaultValue = "month") String period,
                                           @RequestParam(required = false) Integer year,
                                           @RequestParam(defaultValue = "1") int n,
                                           @AuthenticationPrincipal Jwt jwt) {
        return csv("costi.csv", service.costsCsv(period, year(year), n, AmministratorePiattaforma.from(jwt)));
    }

    @GetMapping("/costs")
    public PaginaDto<CostoDto> costs(@RequestParam(defaultValue = "0") int page,
                                     @RequestParam(defaultValue = "50") int size,
                                     @RequestParam(required = false) LocalDate from,
                                     @RequestParam(required = false) LocalDate to,
                                     @RequestParam(required = false) String category,
                                     @RequestParam(required = false) UUID tenantId,
                                     @RequestParam(required = false) String q) {
        return service.listCosts(page, size, from, to, category, tenantId, q);
    }

    @PutMapping("/costs/{id}")
    public CostoDto saveCost(@PathVariable UUID id, @Valid @RequestBody CostoInput input,
                             @AuthenticationPrincipal Jwt jwt) {
        return service.saveCost(id, input, AmministratorePiattaforma.from(jwt));
    }

    @DeleteMapping("/costs/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteCost(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        service.deleteCost(id, AmministratorePiattaforma.from(jwt));
    }

    private static int year(Integer year) {
        return year == null ? LocalDate.now().getYear() : year;
    }

    private static ResponseEntity<byte[]> csv(String name, String body) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=UTF-8")
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "\"")
                .body(body.getBytes(StandardCharsets.UTF_8));
    }
}
