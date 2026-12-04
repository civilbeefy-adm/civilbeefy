package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * All'avvio porta le aziende già esistenti allo stesso punto di quelle nuove: ruolo di sistema e modelli
 * standard (ADR 0035, voce 2.2). Idempotente; un modello aggiunto in una release successiva arriva così a
 * tutte le aziende, senza assegnarlo a nessuno (voce 2.8 per l'aggiornamento dei modelli esistenti).
 */
@Component
class AssicuraRuoliAvvio implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AssicuraRuoliAvvio.class);

    private final JdbcTemplate jdbc;
    private final RuoliAziendaService ruoli;

    AssicuraRuoliAvvio(JdbcTemplate jdbc, RuoliAziendaService ruoli) {
        this.jdbc = jdbc;
        this.ruoli = ruoli;
    }

    @Override
    public void run(ApplicationArguments args) {
        List<UUID> aziende = ContestoWorker.callAs("platform-admin",
                () -> jdbc.queryForList("SELECT id FROM tenants", UUID.class));
        int aggiornate = 0;
        for (UUID tenantId : aziende) {
            try {
                List<String> creati = ContestoTenant.callAs(tenantId, () -> ruoli.assicuraRuoli(tenantId));
                if (!creati.isEmpty()) {
                    aggiornate++;
                }
            } catch (RuntimeException e) {
                // Predisposizione non essenziale (nessuna lettura la usa ancora): un'azienda in errore non deve
                // impedire l'avvio per tutte le altre. Si ritenta al prossimo avvio.
                log.error("Ruoli non predisposti per l'azienda {}", tenantId, e);
            }
        }
        if (aggiornate > 0) {
            log.info("Ruoli predisposti per {} aziende", aggiornate);
        }
    }
}
