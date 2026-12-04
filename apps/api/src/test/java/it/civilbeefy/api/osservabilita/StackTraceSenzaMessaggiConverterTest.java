package it.civilbeefy.api.osservabilita;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxy;
import org.junit.jupiter.api.Test;

class StackTraceSenzaMessaggiConverterTest {

    @Test
    void keepsClassesAndLinesButNotExceptionMessages() {
        LoggerContext contesto = new LoggerContext();
        Logger logger = contesto.getLogger("prova");
        Exception causa = new IllegalStateException("Key (email)=(mario.rossi@example.com) already exists");
        Exception errore = new RuntimeException("Invalid Addresses: lucia@example.com", causa);
        LoggingEvent evento = new LoggingEvent("f", logger, Level.ERROR, "x", errore, null);

        String testo = new StackTraceSenzaMessaggiConverter().convert(evento);

        assertThat(testo).contains("java.lang.RuntimeException", "Caused by: java.lang.IllegalStateException",
                "StackTraceSenzaMessaggiConverterTest");
        assertThat(testo).doesNotContain("example.com").doesNotContain("Invalid Addresses").doesNotContain("already exists");
    }

    @Test
    void returnsEmptyWithoutThrowable() {
        LoggerContext contesto = new LoggerContext();
        LoggingEvent evento = new LoggingEvent("f", contesto.getLogger("prova"), Level.INFO, "x", null, null);

        assertThat(new StackTraceSenzaMessaggiConverter().convert(evento)).isEmpty();
    }
}
