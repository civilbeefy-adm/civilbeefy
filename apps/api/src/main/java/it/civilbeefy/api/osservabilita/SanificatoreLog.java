package it.civilbeefy.api.osservabilita;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;
import java.util.regex.Pattern;

import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.classic.spi.StackTraceElementProxy;

/**
 * Ripulisce i log prima di salvarli nella tabella degli errori (privacy: docs/moduli/errori.md).
 * Dei messaggi delle eccezioni non si salva nulla: possono contenere dati personali (ad esempio le
 * violazioni di vincoli del database). Dello stack trace restano solo classi, metodi e righe.
 */
final class SanificatoreLog {

    static final int MAX_MESSAGGIO = 500;
    static final int MAX_STACK = 8000;
    static final int MAX_REQUEST_ID = 64;
    private static final int MAX_CAUSE = 10;
    private static final int MAX_RIGHE = 25;

    private static final Pattern EMAIL = Pattern.compile("[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+");
    private static final Pattern JWT = Pattern.compile("eyJ[\\w-]+\\.[\\w-]+\\.[\\w-]+");
    private static final Pattern BEARER = Pattern.compile("(?i)\\b(bearer|basic)\\s+\\S+");
    private static final Pattern SEGRETO = Pattern.compile(
            "(?i)\\b(password|passwd|pwd|secret|token|api[_-]?key|authorization)\\b(\\s*[=:]\\s*)\\S+");
    private static final Pattern LUNGA = Pattern.compile("[A-Za-z0-9_\\-+/=]{32,}");

    private SanificatoreLog() {
    }

    /** Maschera email e token eventualmente scritti nel testo del log; tronca a 500 caratteri. */
    static String maschera(String testo) {
        if (testo == null) {
            return "";
        }
        String s = EMAIL.matcher(testo).replaceAll("***@***");
        s = JWT.matcher(s).replaceAll("***");
        s = BEARER.matcher(s).replaceAll("$1 ***");
        s = SEGRETO.matcher(s).replaceAll("$1$2***");
        s = LUNGA.matcher(s).replaceAll("***");
        return s.length() > MAX_MESSAGGIO ? s.substring(0, MAX_MESSAGGIO) : s;
    }

    /** Solo classi, metodi e righe, causa compresa, senza i messaggi delle eccezioni; troncato. */
    static String stackTrace(IThrowableProxy throwable) {
        if (throwable == null) {
            return null;
        }
        StringBuilder out = new StringBuilder();
        IThrowableProxy current = throwable;
        for (int i = 0; current != null && i < MAX_CAUSE && out.length() < MAX_STACK; i++) {
            out.append(i == 0 ? "" : "Caused by: ").append(current.getClassName()).append('\n');
            StackTraceElementProxy[] frames = current.getStackTraceElementProxyArray();
            if (frames != null) {
                for (int r = 0; r < frames.length && r < MAX_RIGHE; r++) {
                    StackTraceElementProxy frame = frames[r];
                    out.append("\tat ").append(frame.getStackTraceElement()).append('\n');
                    if (out.length() >= MAX_STACK) {
                        break;
                    }
                }
            }
            current = current.getCause();
        }
        return out.length() > MAX_STACK ? out.substring(0, MAX_STACK) : out.toString();
    }

    /** Impronta di raggruppamento: logger, modello, eccezione e primo punto nel nostro codice. */
    static String impronta(String logger, String modello, IThrowableProxy throwable) {
        String eccezione = throwable == null ? "" : throwable.getClassName();
        String punto = primoPuntoNostro(throwable);
        return sha256(logger + '\n' + modello + '\n' + eccezione + '\n' + punto);
    }

    private static String primoPuntoNostro(IThrowableProxy throwable) {
        IThrowableProxy current = throwable;
        for (int i = 0; current != null && i < MAX_CAUSE; i++, current = current.getCause()) {
            StackTraceElementProxy[] frames = current.getStackTraceElementProxyArray();
            if (frames == null) {
                continue;
            }
            for (StackTraceElementProxy frame : frames) {
                StackTraceElement element = frame.getStackTraceElement();
                if (element.getClassName().startsWith("it.civilbeefy.")) {
                    return element.getClassName() + '.' + element.getMethodName();
                }
            }
        }
        return "";
    }

    static String sha256(String testo) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(testo.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static UUID uuidOppureNull(String valore) {
        try {
            return valore == null || valore.isBlank() ? null : UUID.fromString(valore);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    static String requestIdOppureNull(String valore) {
        if (valore == null || valore.isBlank()) {
            return null;
        }
        return valore.length() > MAX_REQUEST_ID ? valore.substring(0, MAX_REQUEST_ID) : valore;
    }
}
