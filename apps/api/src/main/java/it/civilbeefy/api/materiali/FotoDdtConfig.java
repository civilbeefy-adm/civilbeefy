package it.civilbeefy.api.materiali;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Foto e PDF dei DDT (voce 1.14a): allegati con {@code entityType = delivery_notes} appesi al DDT. Oltre a
 * {@code attachments:read/write} servono i permessi dei DDT e il controllo di riga di {@link DdtService#puoAccedere}
 * (chi ha caricato il DDT, o chi gestisce i DDT del cantiere).
 */
@Configuration
class FotoDdtConfig {

    static final String ENTITY_TYPE = "delivery_notes";

    FotoDdtConfig(DdtService ddt) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(DdtService.DDT_VIEW, DdtService.CARICA_VIEW),
                Set.of(DdtService.DDT_EDIT, DdtService.CARICA_EDIT),
                ddt::puoAccedere));
    }
}
