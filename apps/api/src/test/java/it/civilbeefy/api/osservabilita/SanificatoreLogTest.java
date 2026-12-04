package it.civilbeefy.api.osservabilita;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.spi.ThrowableProxy;
import org.junit.jupiter.api.Test;

class SanificatoreLogTest {

    @Test
    void masksEmailsAndTokensInTheTemplate() {
        String masked = SanificatoreLog.maschera(
                "Utente mario.rossi@example.com con Bearer abc.def password=hunter2 jwt eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl "
                        + "chiave A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7");
        assertThat(masked).doesNotContain("mario.rossi", "abc.def", "hunter2", "eyJhbGciOi", "A1b2C3d4E5f6")
                .contains("***@***", "password=***");
    }

    @Test
    void truncatesTheTemplateTo500Characters() {
        assertThat(SanificatoreLog.maschera("x ".repeat(600))).hasSize(500);
    }

    @Test
    void stackTraceKeepsClassesAndLinesButNeverExceptionMessages() {
        Exception e = new IllegalStateException("segreto mario.rossi@example.com",
                new IllegalArgumentException("altro-dato-personale"));
        String stack = SanificatoreLog.stackTrace(new ThrowableProxy(e));
        assertThat(stack).contains("java.lang.IllegalStateException", "Caused by: java.lang.IllegalArgumentException",
                "SanificatoreLogTest.stackTraceKeepsClassesAndLinesButNeverExceptionMessages")
                .doesNotContain("segreto", "mario.rossi", "altro-dato-personale");
        assertThat(SanificatoreLog.stackTrace(null)).isNull();
    }

    @Test
    void fingerprintGroupsEqualErrorsAndSeparatesDifferentOnes() {
        ThrowableProxy a = new ThrowableProxy(new IllegalStateException("uno"));
        ThrowableProxy b = new ThrowableProxy(new IllegalStateException("due"));
        assertThat(SanificatoreLog.impronta("l", "modello {}", a)).isEqualTo(SanificatoreLog.impronta("l", "modello {}", b))
                .isNotEqualTo(SanificatoreLog.impronta("l", "altro {}", a))
                .isNotEqualTo(SanificatoreLog.impronta("l", "modello {}", null));
    }

    @Test
    void capsRowsPerMinuteForTheSameFingerprint() {
        RegistroErroriAppender.azzera();
        int consentiti = 0;
        for (int i = 0; i < RegistroErroriAppender.TETTO_PER_MINUTO + 5; i++) {
            if (RegistroErroriAppender.consentito("fp", 100)) {
                consentiti++;
            }
        }
        assertThat(consentiti).isEqualTo(RegistroErroriAppender.TETTO_PER_MINUTO);
        assertThat(RegistroErroriAppender.consentito("fp", 101)).isTrue();
        assertThat(RegistroErroriAppender.consentito("altra", 100)).isTrue();
    }

    @Test
    void validatesRequestIdAndTenant() {
        assertThat(SanificatoreLog.uuidOppureNull("non-uuid")).isNull();
        assertThat(SanificatoreLog.requestIdOppureNull("x".repeat(100))).hasSize(64);
    }

    @Test
    void unhandledExceptionsWithDifferentRootCausesGetDifferentFingerprints() {
        ThrowableProxy a = new ThrowableProxy(new jakarta.servlet.ServletException("w", new IllegalStateException("x")));
        ThrowableProxy b = new ThrowableProxy(new jakarta.servlet.ServletException("w", new NullPointerException("y")));
        assertThat(SanificatoreLog.impronta("l", "m", a)).isNotEqualTo(SanificatoreLog.impronta("l", "m", b));
        assertThat(SanificatoreLog.radice(a).getClassName()).isEqualTo("java.lang.IllegalStateException");
    }

    @Test
    void frameworkLogsWithoutArgumentsKeepOnlyTheLoggerName() {
        assertThat(SanificatoreLog.modello("org.springframework.web.X", "Resolved [Errore: valore-segreto]", null))
                .isEqualTo("Messaggio del logger org.springframework.web.X");
        assertThat(SanificatoreLog.modello("it.civilbeefy.api.Y", "Importo {} rifiutato", new Object[] {"v"}))
                .isEqualTo("Importo {} rifiutato");
    }

    @Test
    void aFullQueueDropsEventsAndCountsThemWithoutBlocking() {
        RegistroErroriAppender.azzera();
        RegistroErroriAppender appender = new RegistroErroriAppender();
        appender.start();
        ch.qos.logback.classic.Logger logger =
                (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger("it.civilbeefy.api.prova.Coda");
        // La coda è statica: lo ScrittoreErrori di un contesto Spring già avviato da altri test la svuota ogni
        // pochi secondi. Si continua quindi a riempirla finché non scarta qualcosa (con un limite), invece di
        // contare su un numero fisso di eventi che lo scrittore potrebbe consumare a metà.
        int massimo = RegistroErroriAppender.CAPIENZA_CODA * 50;
        for (int i = 0; i < massimo && RegistroErroriAppender.SCARTATI_CODA_PIENA.get() == 0; i++) {
            appender.doAppend(new ch.qos.logback.classic.spi.LoggingEvent(
                    "x", logger, ch.qos.logback.classic.Level.ERROR, "evento distinto " + i, null, null));
        }
        assertThat(RegistroErroriAppender.CODA.size()).isLessThanOrEqualTo(RegistroErroriAppender.CAPIENZA_CODA);
        assertThat(RegistroErroriAppender.SCARTATI_CODA_PIENA.get()).isPositive();
        RegistroErroriAppender.azzera();
    }
}
