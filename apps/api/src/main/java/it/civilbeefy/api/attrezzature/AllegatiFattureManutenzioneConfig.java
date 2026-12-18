package it.civilbeefy.api.attrezzature;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * PDF e foto delle fatture di manutenzione (voce 1.16e): allegati con {@code entityType =
 * equipment_maintenance_invoices}. Oltre a {@code attachments:read/write} serve la voce «Fatture manutenzioni»: chi vede
 * la riga «Manutenzioni» del mezzo senza importi non apre la fattura.
 */
@Configuration
class AllegatiFattureManutenzioneConfig {

    static final String ENTITY_TYPE = "equipment_maintenance_invoices";

    AllegatiFattureManutenzioneConfig() {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(FatturaManutenzioneService.VIEW, FatturaManutenzioneService.EDIT),
                Set.of(FatturaManutenzioneService.EDIT), null));
    }
}
