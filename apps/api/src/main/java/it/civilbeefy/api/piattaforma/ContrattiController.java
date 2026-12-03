package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoInput;
import it.civilbeefy.api.contratti.ContrattiDtos.FileInput;
import it.civilbeefy.api.contratti.ContrattiDtos.UrlCaricamentoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.UrlScaricamentoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.VersioneDto;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contratti delle aziende (voce 1.3, docs/moduli/contratto.md): solo per gli amministratori della piattaforma,
 * mai visibili alle aziende. Nessuna cancellazione di contratti o versioni: si correggono con una nuova versione.
 */
@RestController
@RequestMapping("/api/platform/tenants/{tenantId}/contracts")
@PreAuthorize("hasAuthority('" + PiattaformaSicurezzaConfig.PLATFORM_ADMIN + "')")
public class ContrattiController {

    private final ContrattiPiattaformaService service;

    public ContrattiController(ContrattiPiattaformaService service) {
        this.service = service;
    }

    @GetMapping
    public List<ContrattoDto> elenco(@PathVariable UUID tenantId) {
        return service.elenco(tenantId);
    }

    @PutMapping("/{contractId}")
    public ContrattoDto salva(@PathVariable UUID tenantId, @PathVariable UUID contractId,
                              @Valid @RequestBody ContrattoInput input, @AuthenticationPrincipal Jwt jwt) {
        return service.salva(tenantId, contractId, input, AmministratorePiattaforma.from(jwt));
    }

    @GetMapping("/{contractId}/files")
    public List<VersioneDto> versioni(@PathVariable UUID tenantId, @PathVariable UUID contractId) {
        return service.versioni(tenantId, contractId);
    }

    @PostMapping("/{contractId}/files/{fileId}/upload-url")
    public ResponseEntity<UrlCaricamentoDto> urlCaricamento(@PathVariable UUID tenantId, @PathVariable UUID contractId,
                                                            @PathVariable UUID fileId,
                                                            @Valid @RequestBody FileInput file) {
        return senzaCache(service.urlCaricamento(tenantId, contractId, fileId, file));
    }

    @PutMapping("/{contractId}/files/{fileId}")
    public VersioneDto conferma(@PathVariable UUID tenantId, @PathVariable UUID contractId, @PathVariable UUID fileId,
                                @Valid @RequestBody FileInput file, @AuthenticationPrincipal Jwt jwt) {
        return service.conferma(tenantId, contractId, fileId, file, AmministratorePiattaforma.from(jwt));
    }

    @GetMapping("/{contractId}/files/{fileId}/download-url")
    public ResponseEntity<UrlScaricamentoDto> urlScaricamento(@PathVariable UUID tenantId,
                                                              @PathVariable UUID contractId,
                                                              @PathVariable UUID fileId,
                                                              @AuthenticationPrincipal Jwt jwt) {
        return senzaCache(service.urlScaricamento(tenantId, contractId, fileId, AmministratorePiattaforma.from(jwt)));
    }

    /** Gli URL firmati non si conservano né in cache del browser né in quelle intermedie. */
    private static <T> ResponseEntity<T> senzaCache(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
