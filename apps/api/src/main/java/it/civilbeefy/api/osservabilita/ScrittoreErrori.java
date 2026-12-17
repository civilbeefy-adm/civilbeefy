package it.civilbeefy.api.osservabilita;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import it.civilbeefy.api.tenant.ContestoWorker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Scrive nel database gli errori raccolti da {@link RegistroErroriAppender} e cancella quelli più
 * vecchi di 30 giorni (docs/moduli/errori.md, ADR 0034). Lavora con il worker {@code error-log},
 * l'unico che la RLS di {@code platform_errors} abilita a inserire e cancellare.
 *
 * <p>Se il database non risponde gli eventi si perdono: restano i log JSON del server.
 */
@Component
public class ScrittoreErrori {

    public static final String WORKER = "error-log";
    static final Duration CONSERVAZIONE = Duration.ofDays(30);
    private static final int LOTTO = 200;
    private static final Logger LOG = LoggerFactory.getLogger(ScrittoreErrori.class);

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final AtomicLong scartatiGiaSegnalati = new AtomicLong();

    public ScrittoreErrori(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /**
     * Svuota la coda, un lotto per volta. Restituisce le righe scritte. Sincronizzato: chi lo chiama mentre gira quello
     * pianificato aspetta che le righe già prese dalla coda siano scritte.
     */
    @Scheduled(fixedDelayString = "${civil-beefy.observability.error-log.interval:2s}")
    public synchronized int svuota() {
        int scritte = 0;
        List<ErroreRegistrato> lotto = new ArrayList<>(LOTTO);
        while (RegistroErroriAppender.CODA.drainTo(lotto, LOTTO) > 0) {
            scritte += scrivi(lotto);
            lotto.clear();
        }
        segnalaScartati();
        return scritte;
    }

    private int scrivi(List<ErroreRegistrato> lotto) {
        RegistroErroriAppender.IN_SCRITTURA.set(Boolean.TRUE);
        try {
            ContestoWorker.callAs(WORKER, () -> jdbc.batchUpdate("""
                    INSERT INTO platform_errors (id, occurred_at, level, logger, message_template, exception_class,
                                                 stack_trace, fingerprint, tenant_id, request_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, lotto, lotto.size(), (ps, e) -> {
                ps.setObject(1, UuidV7.next());
                ps.setTimestamp(2, Timestamp.from(e.occurredAt()));
                ps.setString(3, e.level());
                ps.setString(4, e.logger());
                ps.setString(5, e.messageTemplate());
                ps.setString(6, e.exceptionClass());
                ps.setString(7, e.stackTrace());
                ps.setString(8, e.fingerprint());
                if (e.tenantId() == null) {
                    ps.setNull(9, Types.OTHER);
                } else {
                    ps.setObject(9, e.tenantId());
                }
                ps.setString(10, e.requestId());
            }));
            return lotto.size();
        } catch (RuntimeException e) {
            // Database non raggiungibile: il lotto si perde, restano i log del server. Non si ritenta.
            // Questo logger sta nel package escluso dalla raccolta: nessun ciclo.
            LOG.warn("Errori non salvati nella console ({} eventi persi): {}", lotto.size(), e.getClass().getName());
            return 0;
        } finally {
            RegistroErroriAppender.IN_SCRITTURA.remove();
        }
    }

    private void segnalaScartati() {
        long totale = RegistroErroriAppender.SCARTATI_CODA_PIENA.get() + RegistroErroriAppender.SCARTATI_TETTO.get();
        long precedente = scartatiGiaSegnalati.getAndSet(totale);
        if (totale > precedente) {
            LOG.info("Errori non registrati nella console: {} (coda piena: {}, tetto al minuto: {})",
                    totale - precedente, RegistroErroriAppender.SCARTATI_CODA_PIENA.get(),
                    RegistroErroriAppender.SCARTATI_TETTO.get());
        }
    }

    /** Processo giornaliero: idempotente, si può ripetere. Restituisce le righe cancellate. */
    @Scheduled(cron = "${civil-beefy.observability.error-log.cleanup-cron:0 20 3 * * *}")
    public int pulisci() {
        Instant limite = clock.instant().minus(CONSERVAZIONE);
        RegistroErroriAppender.IN_SCRITTURA.set(Boolean.TRUE);
        try {
            return ContestoWorker.callAs(WORKER,
                    () -> jdbc.update("DELETE FROM platform_errors WHERE occurred_at < ?", Timestamp.from(limite)));
        } catch (RuntimeException e) {
            return 0;
        } finally {
            RegistroErroriAppender.IN_SCRITTURA.remove();
        }
    }
}
