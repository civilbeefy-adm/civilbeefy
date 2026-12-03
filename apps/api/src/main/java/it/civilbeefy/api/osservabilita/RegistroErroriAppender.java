package it.civilbeefy.api.osservabilita;

import java.time.Instant;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.classic.spi.ThrowableProxy;
import ch.qos.logback.core.AppenderBase;

/**
 * Appender Logback che prende i log {@code WARN} ed {@code ERROR} e li mette in una coda limitata;
 * {@link ScrittoreErrori} la svuota in modo asincrono nel database. Non blocca mai la richiesta:
 * se la coda è piena, o la stessa impronta supera il tetto al minuto, l'evento si scarta e si conta.
 *
 * <p>È dichiarato in {@code logback-spring.xml}, quindi nasce prima del contesto Spring: per questo
 * la coda è statica. Gli errori della raccolta stessa (logger di questo package e scritture in corso)
 * non vengono raccolti, così non nascono cicli.
 */
public class RegistroErroriAppender extends AppenderBase<ILoggingEvent> {

    static final int CAPIENZA_CODA = 1000;
    static final int TETTO_PER_MINUTO = 20;
    private static final int MAX_IMPRONTE = 5000;
    private static final String PACKAGE_RACCOLTA = "it.civilbeefy.api.osservabilita.";

    static final BlockingQueue<ErroreRegistrato> CODA = new ArrayBlockingQueue<>(CAPIENZA_CODA);
    static final AtomicLong SCARTATI_CODA_PIENA = new AtomicLong();
    static final AtomicLong SCARTATI_TETTO = new AtomicLong();

    /** Vero sul thread che sta scrivendo nel database: i suoi log non vengono raccolti. */
    static final ThreadLocal<Boolean> IN_SCRITTURA = new ThreadLocal<>();

    private static final Map<String, long[]> CONTEGGI = new ConcurrentHashMap<>();
    /** Eccezioni già registrate (per identità): la stessa non si registra due volte. */
    private static final Set<Throwable> GIA_REGISTRATE =
            Collections.synchronizedSet(Collections.newSetFromMap(new WeakHashMap<>()));

    @Override
    protected void append(ILoggingEvent event) {
        if (!event.getLevel().isGreaterOrEqual(Level.WARN) || Boolean.TRUE.equals(IN_SCRITTURA.get())
                || event.getLoggerName().startsWith(PACKAGE_RACCOLTA)
                        && !event.getLoggerName().equals(ContestoLogRichiestaFilter.class.getName())) {
            return;
        }
        try {
            IThrowableProxy proxy = event.getThrowableProxy();
            if (proxy instanceof ThrowableProxy tp && !GIA_REGISTRATE.add(tp.getThrowable())) {
                return;
            }
            String modello = SanificatoreLog.modello(event.getLoggerName(), event.getMessage(), event.getArgumentArray());
            String impronta = SanificatoreLog.impronta(event.getLoggerName(), modello, proxy);
            if (!consentito(impronta, event.getTimeStamp() / 60_000)) {
                SCARTATI_TETTO.incrementAndGet();
                return;
            }
            Map<String, String> mdc = event.getMDCPropertyMap();
            ErroreRegistrato errore = new ErroreRegistrato(Instant.ofEpochMilli(event.getTimeStamp()),
                    event.getLevel().isGreaterOrEqual(Level.ERROR) ? "ERROR" : "WARN", event.getLoggerName(), modello,
                    proxy == null ? null : SanificatoreLog.radice(proxy).getClassName(), SanificatoreLog.stackTrace(proxy), impronta,
                    SanificatoreLog.uuidOppureNull(mdc.get(ContestoLogRichiestaFilter.TENANT_ID_MDC_KEY)),
                    SanificatoreLog.requestIdOppureNull(mdc.get(ContestoLogRichiestaFilter.REQUEST_ID_MDC_KEY)));
            if (!CODA.offer(errore)) {
                SCARTATI_CODA_PIENA.incrementAndGet();
            }
        } catch (RuntimeException e) {
            // La raccolta non deve mai far fallire chi sta loggando.
            addWarn("Evento non raccolto: " + e.getClass().getName());
        }
    }

    /** Tetto di righe al minuto per la stessa impronta. */
    static boolean consentito(String impronta, long minuto) {
        if (CONTEGGI.size() > MAX_IMPRONTE) {
            CONTEGGI.values().removeIf(v -> v[0] < minuto);
            if (CONTEGGI.size() > MAX_IMPRONTE) {
                return false;
            }
        }
        long[] stato = CONTEGGI.compute(impronta, (k, v) -> {
            if (v == null || v[0] != minuto) {
                return new long[] {minuto, 1};
            }
            v[1]++;
            return v;
        });
        return stato[1] <= TETTO_PER_MINUTO;
    }

    /** Solo per i test. */
    static void azzera() {
        CODA.clear();
        CONTEGGI.clear();
        SCARTATI_CODA_PIENA.set(0);
        SCARTATI_TETTO.set(0);
    }
}
