package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.Set;
import java.util.TreeSet;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Catalogo dei permessi per l'editor dei ruoli e per le etichette del frontend (ADR 0035). Non contiene dati
 * dell'azienda: basta essere autenticati.
 */
@RestController
@RequestMapping("/api/permissions")
public class CatalogoPermessiController {

    private final CatalogoPermessi catalogo;

    public CatalogoPermessiController(CatalogoPermessi catalogo) {
        this.catalogo = catalogo;
    }

    @GetMapping("/catalog")
    public List<PermessoCatalogoDto> catalog() {
        return catalogo.tutti().stream().map(PermessoCatalogoDto::da).toList();
    }

    /** Contratto JSON (in inglese, come il resto delle API). */
    public record PermessoCatalogoDto(String code, String module, String level, String label, Set<String> implies,
            boolean scopeApplicable, boolean interfaceOnly) {

        static PermessoCatalogoDto da(DefinizionePermesso p) {
            return new PermessoCatalogoDto(p.codice(), p.modulo(), p.livello().name(), p.etichetta(),
                    new TreeSet<>(p.implica()), p.ambitoApplicabile(), p.soloInterfaccia());
        }
    }
}
