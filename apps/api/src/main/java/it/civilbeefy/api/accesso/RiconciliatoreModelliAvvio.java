package it.civilbeefy.api.accesso;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * All'avvio applica a tutte le aziende i modelli di ruolo nuovi o aggiornati (ADR 0035, voce 2.8). Idempotente;
 * un errore non impedisce l'avvio e si ritenta al prossimo.
 */
@Component
class RiconciliatoreModelliAvvio implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(RiconciliatoreModelliAvvio.class);

    private final RiconciliatoreModelli riconciliatore;

    RiconciliatoreModelliAvvio(RiconciliatoreModelli riconciliatore) {
        this.riconciliatore = riconciliatore;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            var modificate = riconciliatore.tutte(true).stream().filter(RiconciliatoreModelli.Rapporto::haModifiche)
                    .count();
            if (modificate > 0) {
                log.info("Modelli di ruolo riconciliati per {} aziende", modificate);
            }
        } catch (RuntimeException e) {
            log.error("Riconciliazione dei modelli di ruolo non riuscita", e);
        }
    }
}
