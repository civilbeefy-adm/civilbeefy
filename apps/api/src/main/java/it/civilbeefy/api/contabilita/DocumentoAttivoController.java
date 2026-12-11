package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.VersioneAttesa;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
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
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contabilità attiva (voce 1.17c): SAL, fatture, liste in economia, riserve e accordi bonari verso il committente.
 * L'incasso viaggia nello stesso {@code PUT} (campo {@code collectedOn}), così passa dalla outbox come ogni scrittura.
 */
@RestController
@RequestMapping("/api/active-documents")
public class DocumentoAttivoController {

    private final DocumentoAttivoService service;

    public DocumentoAttivoController(DocumentoAttivoService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('contabilita-attiva:view')")
    public List<DocumentoAttivoDto> list(@AuthenticationPrincipal Jwt jwt, Authentication auth,
                                         @RequestParam(required = false) UUID siteId) {
        return service.elenco(siteId, jwt.getSubject(), VerificheContabilita.permessi(auth));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('contabilita-attiva:edit')")
    public DocumentoAttivoDto upsert(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id,
                                     @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
                                     @Valid @RequestBody DocumentoAttivoDto.Input input) {
        return service.upsert(id, input, VersioneAttesa.daIfMatch(ifMatch), jwt.getSubject(),
                VerificheContabilita.permessi(auth));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAuthority('contabilita-attiva:edit')")
    public void delete(@AuthenticationPrincipal Jwt jwt, Authentication auth, @PathVariable UUID id) {
        service.delete(id, jwt.getSubject(), VerificheContabilita.permessi(auth));
    }
}
