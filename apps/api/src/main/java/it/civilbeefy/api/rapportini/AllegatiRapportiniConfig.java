package it.civilbeefy.api.rapportini;

import java.util.Set;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Configuration;

/**
 * Allegati dei rapportini (ADR 0047): foto dei compiti ({@code todo_tasks}) e degli esiti ({@code todo_task_outcomes})
 * della lista da fare (1.13c), audio dei racconti ({@code daily_report_dictations}, 1.13b), foto del giorno ({@code daily_reports}, 4.5b). Oltre a
 * {@code attachments:read/write} servono i permessi delle pagine e il controllo di riga dei servizi.
 */
@Configuration
class AllegatiRapportiniConfig {

    static final String FOTO_COMPITI = "todo_tasks";
    static final String FOTO_ESITI = "todo_task_outcomes";
    static final String FOTO_RAPPORTINI = "daily_reports";
    static final String AUDIO_RACCONTI = "daily_report_dictations";

    AllegatiRapportiniConfig(CompitoService compiti, RaccontoService racconti,
                              RapportinoService rapportini) {
        PermessiEntitaDominio.registra(FOTO_COMPITI, new PermessiEntita(
                Set.of(CompitoService.VIEW, CompitoService.EDIT, CompitoService.ORE_VIEW),
                Set.of(CompitoService.EDIT), compiti::puoAccedere));
        PermessiEntitaDominio.registra(FOTO_ESITI, new PermessiEntita(
                Set.of(CompitoService.VIEW, CompitoService.EDIT, CompitoService.ORE_VIEW),
                Set.of(CompitoService.ORE_EDIT), compiti::puoAccedereEsito));
        PermessiEntitaDominio.registra(FOTO_RAPPORTINI, new PermessiEntita(
                Set.of(RaccontoService.EDIT, RapportinoService.VIEW_GIORNO, RapportinoService.VIEW_ARCHIVIO),
                Set.of(RaccontoService.EDIT), rapportini::puoAccedere));
        PermessiEntitaDominio.registra(AUDIO_RACCONTI, new PermessiEntita(
                Set.of(RaccontoService.EDIT), Set.of(RaccontoService.EDIT), racconti::puoAccedere));
    }
}
