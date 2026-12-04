package it.civilbeefy.api.piattaforma;

import java.util.List;

import it.civilbeefy.api.piattaforma.BackfillRuoliService.RisultatoBackfill;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * All'avvio porta nel database i ruoli e le assegnazioni che il provider di identità ha già (backfill, ADR 0035
 * voce 2.4) per tutte le aziende, senza passare dalla console. È lo stesso allineamento della console, quindi
 * solo additivo e idempotente: dove l'azienda o la console hanno già scritto sui ruoli si limita ai ruoli
 * nuovi e non annulla mai una modifica fatta nel database. Il provider non viene mai modificato.
 *
 * <p>Gira in un thread a parte, per non ritardare l'avvio, e ritenta se il provider non è ancora raggiungibile
 * (le aziende con errore). Si disattiva con {@code civil-beefy.security.backfill-ruoli-avvio=false}.
 */
@Component
@ConditionalOnProperty(name = "civil-beefy.security.backfill-ruoli-avvio", havingValue = "true", matchIfMissing = true)
class BackfillRuoliAvvio implements ApplicationRunner {

    static final AmministratorePiattaforma SISTEMA = new AmministratorePiattaforma("system",
            "Avvio automatico", null);
    private static final Logger log = LoggerFactory.getLogger(BackfillRuoliAvvio.class);
    private static final int TENTATIVI = 6;
    private static final long ATTESA_MS = 30_000;

    private final BackfillRuoliService backfill;

    BackfillRuoliAvvio(BackfillRuoliService backfill) {
        this.backfill = backfill;
    }

    @Override
    public void run(ApplicationArguments args) {
        Thread t = new Thread(this::conRitentativi, "backfill-ruoli-avvio");
        t.setDaemon(true);
        t.start();
    }

    private void conRitentativi() {
        for (int i = 1; i <= TENTATIVI; i++) {
            try {
                if (esegui() == 0) {
                    return;
                }
                log.warn("Backfill dei ruoli all'avvio: alcune aziende non lette (tentativo {}/{})", i, TENTATIVI);
            } catch (RuntimeException e) {
                log.error("Backfill dei ruoli all'avvio non riuscito (tentativo {}/{})", i, TENTATIVI, e);
            }
            try {
                Thread.sleep(ATTESA_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    /** Un giro su tutte le aziende. Restituisce quante non si sono potute leggere. */
    int esegui() {
        List<RisultatoBackfill> risultati = backfill.tutte(true, SISTEMA);
        long modificate = risultati.stream().filter(r -> r.rapporto() != null && r.rapporto().haModifiche()).count();
        if (modificate > 0) {
            log.info("Backfill dei ruoli all'avvio: {} aziende allineate", modificate);
        }
        return (int) risultati.stream().filter(r -> r.errore() != null).count();
    }
}
