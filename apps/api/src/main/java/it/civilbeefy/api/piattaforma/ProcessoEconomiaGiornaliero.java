package it.civilbeefy.api.piattaforma;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.economia.EconomiaDtos.StatoFatturazioneDto;
import it.civilbeefy.api.economia.EconomiaService;
import it.civilbeefy.api.economia.EconomiaService.Arretrato;
import it.civilbeefy.api.economia.EconomiaService.DaIncassare;
import it.civilbeefy.api.notifiche.NotificheProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Processo giornaliero dei pagamenti (voce 1.5b, ADR 0058), con {@code app.worker = 'platform-admin'}:
 * <ol>
 *   <li>genera le scadenze del mese per le aziende attive (idempotente);</li>
 *   <li>sospende le aziende attive con un arretrato oltre la soglia ({@code tenant_billing_state}), autore «sistema»
 *       in {@code platform_audit}; la riattivazione resta manuale;</li>
 *   <li>accoda in {@code platform_email_outbox} un solo riepilogo agli amministratori della piattaforma, solo se ci
 *       sono scadenze entro 7 giorni, nuovi ritardi, preavvisi o sospensioni; cancella le email inviate da più di
 *       {@value #GIORNI_CONSERVAZIONE_EMAIL} giorni.</li>
 * </ol>
 * Più istanze dell'API: un lock di transazione fa lavorare una sola istanza; la chiave del riepilogo evita doppioni.
 */
@Component
public class ProcessoEconomiaGiornaliero {

    static final int GIORNI_AVVISO = 7;
    /** Conservazione delle email della piattaforma già inviate o fallite (privacy-gdpr.md). */
    static final int GIORNI_CONSERVAZIONE_EMAIL = 90;
    private static final Logger log = LoggerFactory.getLogger(ProcessoEconomiaGiornaliero.class);
    private static final DateTimeFormatter DATA = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final DateTimeFormatter MESE = DateTimeFormatter.ofPattern("MM/yyyy");

    private final PiattaformaService piattaforma;
    private final EconomiaPiattaformaService economiaPiattaforma;
    private final EconomiaService economia;
    private final JdbcTemplate jdbc;
    private final PiattaformaProperties properties;
    private final NotificheProperties notifiche;
    private final Clock clock;

    public ProcessoEconomiaGiornaliero(PiattaformaService piattaforma, EconomiaPiattaformaService economiaPiattaforma,
                                       EconomiaService economia, JdbcTemplate jdbc, PiattaformaProperties properties,
                                       NotificheProperties notifiche, Clock clock) {
        this.piattaforma = piattaforma;
        this.economiaPiattaforma = economiaPiattaforma;
        this.economia = economia;
        this.jdbc = jdbc;
        this.properties = properties;
        this.notifiche = notifiche;
        this.clock = clock;
    }

    /** Esito di un giro: {@code eseguito = false} se un'altra istanza stava già lavorando. */
    public record Esito(boolean eseguito, int scadenzeCreate, List<UUID> sospese, int email) {
    }

    @Scheduled(cron = "${civil-beefy.platform.economics.daily-cron:0 15 6 * * *}", zone = "Europe/Rome")
    public void run() {
        try {
            Esito esito = esegui(economiaPiattaforma.oggi());
            log.info("Processo pagamenti: scadenze create {}, aziende sospese {}, email accodate {}",
                    esito.scadenzeCreate(), esito.sospese().size(), esito.email());
        } catch (RuntimeException e) {
            log.warn("Processo pagamenti non riuscito: {}", e.getClass().getSimpleName());
        }
    }

    public Esito esegui(LocalDate today) {
        Esito esito = piattaforma.asPlatform(() -> {
            if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(hashtext('economia-giornaliero'))",
                    Boolean.class))) {
                return new Esito(false, 0, List.of(), 0);
            }
            int created = economiaPiattaforma.generaScadenze(PiattaformaService.SISTEMA, today);
            Map<UUID, String> names = new HashMap<>();
            Map<UUID, String> statuses = new HashMap<>();
            jdbc.query("SELECT id, name, status FROM tenants", rs -> {
                UUID id = rs.getObject("id", UUID.class);
                names.put(id, rs.getString("name"));
                statuses.put(id, rs.getString("status"));
            });
            jdbc.query("SELECT tenant_id, name FROM tenant_economic_holders",
                    rs -> { names.putIfAbsent(rs.getObject("tenant_id", UUID.class), rs.getString("name")); });

            List<UUID> suspended = new ArrayList<>();
            List<String> suspendedLines = new ArrayList<>();
            List<String> warnings = new ArrayList<>();
            for (Arretrato a : economia.arretrati(today)) {
                LocalDate suspendOn = a.sospensioneIl(EconomiaPiattaformaService.FUSO);
                if (suspendOn == null || !"active".equals(statuses.get(a.tenantId()))) {
                    continue;
                }
                String line = nome(names, a.tenantId()) + ": " + euro(a.amount()) + " in ritardo dal " + DATA.format(a.oldestDueOn());
                if (!today.isBefore(suspendOn) && confermaSospensione(a, today)) {
                    Map<String, Object> details = Map.of("reason", "payment-overdue", "overdueAmount", a.amount(),
                            "overdueSince", a.oldestDueOn().toString());
                    if (piattaforma.sospendiPerPagamento(a.tenantId(), details)) {
                        economia.segnaSospensioneAutomatica(a.tenantId(), clock.instant());
                        suspended.add(a.tenantId());
                        suspendedLines.add(line);
                    }
                } else if (!today.isBefore(suspendOn.minusDays(GIORNI_AVVISO))) {
                    warnings.add(line + " — sarà sospesa il " + DATA.format(suspendOn));
                }
            }
            List<String> upcoming = righe(economia.daIncassare(today, today.plusDays(GIORNI_AVVISO)), names);
            List<String> newlyLate = righe(economia.daIncassare(today.minusDays(1), today.minusDays(1)), names);
            int emails = accoda(today, suspendedLines, warnings, newlyLate, upcoming);
            jdbc.update("DELETE FROM platform_email_outbox WHERE status <> 'pending' AND created_at < now() - make_interval(days => ?)",
                    GIORNI_CONSERVAZIONE_EMAIL);
            return new Esito(true, created, List.copyOf(suspended), emails);
        });
        // Dopo il commit: la cache degli accessi non deve più vedere attive le aziende sospese.
        esito.sospese().forEach(piattaforma::dimenticaAccesso);
        return esito;
    }

    /**
     * Dopo il lock sulla riga dell'azienda rilegge stato, soglia e riattivazione: se un amministratore l'ha appena
     * riattivata o ha cambiato la soglia, la sospensione non scatta.
     */
    private boolean confermaSospensione(Arretrato a, LocalDate today) {
        if (!"active".equals(piattaforma.bloccaAzienda(a.tenantId()))) {
            return false;
        }
        StatoFatturazioneDto billing = economia.statoFatturazione(a.tenantId());
        LocalDate suspendOn = new Arretrato(a.tenantId(), a.oldestDueOn(), a.amount(), billing.autoSuspendDays(),
                billing.reactivatedAt()).sospensioneIl(EconomiaPiattaformaService.FUSO);
        return suspendOn != null && !today.isBefore(suspendOn);
    }

    private static List<String> righe(List<DaIncassare> dues, Map<UUID, String> names) {
        return dues.stream().map(d -> nome(names, d.tenantId()) + ": " + euro(d.balance()) + " (mese "
                + MESE.format(d.periodMonth()) + ", scadenza " + DATA.format(d.dueOn()) + ")").toList();
    }

    /** Un riepilogo per destinatario, solo se c'è qualcosa da dire; restituisce quante email ha accodato. */
    private int accoda(LocalDate today, List<String> suspended, List<String> warnings, List<String> newlyLate,
                       List<String> upcoming) {
        List<String> to = properties.alertEmails().stream().map(String::trim).filter(s -> !s.isEmpty()).toList();
        if (to.isEmpty() || !notifiche.email().enabled()
                || suspended.isEmpty() && warnings.isEmpty() && newlyLate.isEmpty() && upcoming.isEmpty()) {
            return 0;
        }
        StringBuilder body = new StringBuilder("Riepilogo dei pagamenti delle aziende del ")
                .append(DATA.format(today)).append(".\n");
        sezione(body, "Aziende sospese oggi per mancato pagamento (la riattivazione è manuale, dalla console)", suspended);
        sezione(body, "Preavviso di sospensione automatica", warnings);
        sezione(body, "Nuovi ritardi (scadenza di ieri non incassata)", newlyLate);
        sezione(body, "Scadenze dei prossimi " + GIORNI_AVVISO + " giorni ancora da incassare", upcoming);
        body.append("\nDettagli nella console di piattaforma, scheda Economia di ogni azienda.\n");
        String subject = "Civil Beefy: riepilogo pagamenti del " + DATA.format(today);
        int queued = 0;
        for (String address : to) {
            queued += jdbc.update("""
                    INSERT INTO platform_email_outbox (id, dedupe_key, to_address, subject, body_text)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (dedupe_key) DO NOTHING
                    """, UUID.randomUUID(), "economia-riepilogo:" + today + ":" + address.toLowerCase(Locale.ROOT),
                    address, subject, body.toString());
        }
        return queued;
    }

    private static void sezione(StringBuilder body, String title, List<String> lines) {
        if (lines.isEmpty()) {
            return;
        }
        body.append('\n').append(title).append(":\n");
        lines.forEach(l -> body.append("- ").append(l).append('\n'));
    }

    private static String nome(Map<UUID, String> names, UUID tenantId) {
        return names.getOrDefault(tenantId, "Azienda " + tenantId);
    }

    private static String euro(BigDecimal amount) {
        return String.format(Locale.ITALY, "%,.2f €", amount);
    }
}
