package it.civilbeefy.api.registroerrori;

import java.time.LocalDate;
import java.util.UUID;

import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.piattaforma.PiattaformaSicurezzaConfig;
import it.civilbeefy.api.registroerrori.RegistroErroriDtos.DettaglioGruppoDto;
import it.civilbeefy.api.registroerrori.RegistroErroriDtos.GruppoErroreDto;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Errori dell'API nella console (voce 1.6): solo lettura, solo amministratori della piattaforma. */
@RestController
@RequestMapping("/api/platform/errors")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class RegistroErroriController {

    private final RegistroErroriService service;

    public RegistroErroriController(RegistroErroriService service) {
        this.service = service;
    }

    @GetMapping
    public PaginaDto<GruppoErroreDto> gruppi(@RequestParam(defaultValue = "0") int page,
                                             @RequestParam(defaultValue = "50") int size,
                                             @RequestParam(required = false) LocalDate from,
                                             @RequestParam(required = false) LocalDate to,
                                             @RequestParam(required = false) String level,
                                             @RequestParam(required = false) UUID tenantId,
                                             @RequestParam(required = false) String requestId) {
        return service.gruppi(new RegistroErroriService.Filtro(from, to, level, tenantId, requestId), page, size);
    }

    @GetMapping("/{fingerprint}")
    public DettaglioGruppoDto dettaglio(@PathVariable String fingerprint,
                                        @RequestParam(defaultValue = "0") int page,
                                        @RequestParam(defaultValue = "50") int size,
                                        @RequestParam(required = false) LocalDate from,
                                        @RequestParam(required = false) LocalDate to,
                                        @RequestParam(required = false) String level,
                                        @RequestParam(required = false) UUID tenantId,
                                        @RequestParam(required = false) String requestId) {
        return service.dettaglio(fingerprint, new RegistroErroriService.Filtro(from, to, level, tenantId, requestId),
                page, size);
    }
}
