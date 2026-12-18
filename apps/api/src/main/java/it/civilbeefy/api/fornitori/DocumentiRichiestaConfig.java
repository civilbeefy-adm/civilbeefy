package it.civilbeefy.api.fornitori;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Documenti delle richieste di offerta (voce 1.18b: computo, disegni, schede tecniche, foto): allegati con
 * {@code entityType = quote_requests}. Oltre a {@code attachments:read/write} servono i permessi delle richieste e il
 * controllo di riga di {@link RichiestaOffertaService#puoAccedere} (cantiere del proprio ambito).
 */
@Configuration
class DocumentiRichiestaConfig {

    static final String ENTITY_TYPE = "quote_requests";

    DocumentiRichiestaConfig(RichiestaOffertaService richieste) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(RichiestaOffertaService.VIEW, RichiestaOffertaService.CHIEDE, RichiestaOffertaService.GESTISCE),
                Set.of(RichiestaOffertaService.CHIEDE, RichiestaOffertaService.GESTISCE),
                richieste::puoAccedere));
    }
}
