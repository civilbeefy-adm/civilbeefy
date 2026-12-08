package it.civilbeefy.api.maestranze;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Foto delle attività (voce 1.12d): allegati con {@code entityType = work_hours} appesi alla riga di ore della
 * persona e del giorno. Oltre a {@code attachments:read/write} servono i permessi delle pagine delle ore e il
 * controllo di riga di {@link OraLavoroService#puoAccedere}: l'operaio vede le sue foto, il caposquadra quelle
 * della squadra, il capocantiere quelle dei suoi cantieri.
 */
@Configuration
class FotoOreConfig {

    static final String ENTITY_TYPE = "work_hours";

    FotoOreConfig(OraLavoroService ore) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(OraLavoroService.ORE_VIEW, OraLavoroService.SQUADRA_VIEW, OraLavoroService.PERSONALE_VIEW,
                        OraLavoroService.SUBAPPALTO_VIEW),
                Set.of(OraLavoroService.ORE_EDIT, OraLavoroService.SQUADRA_EDIT, OraLavoroService.PERSONALE_EDIT,
                        OraLavoroService.SUBAPPALTO_EDIT),
                ore::puoAccedere));
    }
}
