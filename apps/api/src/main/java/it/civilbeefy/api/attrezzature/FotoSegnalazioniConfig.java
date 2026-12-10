package it.civilbeefy.api.attrezzature;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Foto delle segnalazioni (voce 1.16b): allegati con {@code entityType = equipment_reports}. Oltre a
 * {@code attachments:read/write} servono i permessi delle segnalazioni e il controllo di riga di
 * {@link SegnalazioneService#puoAccedere} (chi l'ha aperta, o chi gestisce le segnalazioni del cantiere).
 */
@Configuration
class FotoSegnalazioniConfig {

    static final String ENTITY_TYPE = "equipment_reports";

    FotoSegnalazioniConfig(SegnalazioneService segnalazioni) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(SegnalazioneService.VIEW, SegnalazioneService.EDIT),
                Set.of(SegnalazioneService.VIEW, SegnalazioneService.EDIT),
                segnalazioni::puoAccedere));
    }
}
