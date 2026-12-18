package it.civilbeefy.api.fornitori;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Documenti della scheda azienda (voce 1.18a2: visura, fattura, biglietto da visita): allegati con
 * {@code entityType = suppliers}. Oltre a {@code attachments:read/write} servono i permessi dell'Indagine di mercato.
 */
@Configuration
class DocumentiFornitoreConfig {

    static final String ENTITY_TYPE = "suppliers";

    DocumentiFornitoreConfig() {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(FornitoreController.VIEW, FornitoreController.EDIT), Set.of(FornitoreController.EDIT), null));
    }
}
