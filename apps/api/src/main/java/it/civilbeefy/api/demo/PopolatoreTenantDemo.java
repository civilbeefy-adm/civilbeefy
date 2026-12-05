package it.civilbeefy.api.demo;

import java.time.Clock;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.licenze.Licenza;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.notifiche.NotificaService;
import it.civilbeefy.api.notifiche.NuovaNotifica;
import it.civilbeefy.api.notifiche.Pubblico;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.tenant.TipoTenant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Crea il tenant demo ({@code kind=demo}) con dati di esempio.
 *
 * <p>Attivo solo con {@code civil-beefy.demo.enabled=true}: vero di default nel profilo {@code dev},
 * falso in {@code prod} salvo configurazione esplicita ({@code DEMO_ENABLED=true}).
 * Tutte le operazioni girano nel contesto del tenant demo, quindi rispettano la RLS.
 */
@Component
@ConditionalOnProperty(name = "civil-beefy.demo.enabled", havingValue = "true")
public class PopolatoreTenantDemo implements ApplicationRunner {

    /** Id fisso del tenant demo, così il frontend e i test possono riferirlo. */
    public static final UUID DEMO_TENANT_ID = UUID.fromString("00000000-0000-7000-8000-00000000de00");

    private static final Logger log = LoggerFactory.getLogger(PopolatoreTenantDemo.class);

    private final TenantRepository tenants;
    private final LicenzaRepository licenses;
    private final NotificaService notifications;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final RuoliAziendaService ruoli;

    public PopolatoreTenantDemo(TenantRepository tenants, LicenzaRepository licenses,
                            NotificaService notifications, JdbcTemplate jdbc, TransactionTemplate tx, Clock clock,
                            RuoliAziendaService ruoli) {
        this.ruoli = ruoli;
        this.tenants = tenants;
        this.licenses = licenses;
        this.notifications = notifications;
        this.jdbc = jdbc;
        this.tx = tx;
        this.clock = clock;
    }

    @Override
    public void run(ApplicationArguments args) {
        ContestoTenant.runAs(DEMO_TENANT_ID, () -> tx.executeWithoutResult(status -> {
            if (tenants.existsById(DEMO_TENANT_ID)) {
                log.info("Tenant demo già presente");
                return;
            }
            tenants.save(new Tenant(DEMO_TENANT_ID, "Azienda Demo", "demo", TipoTenant.DEMO));
            insertSampleData();
            ruoli.assicuraRuoli(DEMO_TENANT_ID);
            assegnaRuoliDemo();
            log.info("Tenant demo creato");
        }));
    }

    /** Cancella i dati del tenant demo e ricarica quelli iniziali. */
    public void reset() {
        ContestoTenant.runAs(DEMO_TENANT_ID, () -> tx.executeWithoutResult(status -> {
            if (!tenants.existsById(DEMO_TENANT_ID)) {
                tenants.save(new Tenant(DEMO_TENANT_ID, "Azienda Demo", "demo", TipoTenant.DEMO));
            }
            jdbc.update("DELETE FROM notifications WHERE tenant_id = ?", DEMO_TENANT_ID);
            // I dati di dominio di esempio che un verticale aggiunge si cancellano qui, prima delle
            // licenze e nell'ordine inverso alle chiavi esterne: DELETE diretti sul JdbcTemplate
            // eseguono subito e nell'ordine scritto, senza dipendere dal flush di Hibernate.
            licenses.deleteByTenantId(DEMO_TENANT_ID);
            licenses.flush();
            insertSampleData();
            ruoli.assicuraRuoli(DEMO_TENANT_ID);
            assegnaRuoliDemo();
            log.info("Tenant demo ripristinato");
        }));
    }

    /**
     * Ruoli degli utenti demo del realm di sviluppo (infra/keycloak/dev, id fissi): il provider non ha ruoli, i
     * permessi vengono dal database (ADR 0035).
     */
    private void assegnaRuoliDemo() {
        jdbc.update("DELETE FROM user_roles WHERE tenant_id = ?", DEMO_TENANT_ID);
        for (String[] assegnazione : new String[][] {
                {"00000000-0000-7000-8000-00000000de01", "admin"},
                {"00000000-0000-7000-8000-00000000de02", "operaio"},
                {"00000000-0000-7000-8000-00000000de03", "responsabile"}}) {
            jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                    + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                    assegnazione[0], DEMO_TENANT_ID, assegnazione[1]);
        }
    }

    private void insertSampleData() {
        Instant now = clock.instant();
        licenses.save(new Licenza(UUID.randomUUID(), DEMO_TENANT_ID, "demo", 5,
                Set.of(Funzionalita.AI_ASSISTANT), 50, now, null));
        // Scrive subito tenant e licenza: le notifiche si inseriscono con JDBC e hanno una chiave
        // esterna vera verso il tenant, che Hibernate altrimenti scriverebbe solo al commit.
        licenses.flush();
        // Qui un verticale aggiunge i dati di esempio del proprio dominio (createdBy null: non li ha
        // scritti un utente; id generati qui e riusati, un unico saveAll per tabella).
        // Comunicazione con presa visione a tutta l'azienda: chi accede dopo la riceve comunque.
        notifications.send(new NuovaNotifica(UUID.randomUUID(), NuovaNotifica.ANNOUNCEMENT, "announcement",
                "Benvenuto in Civil Beefy",
                "Questa è una comunicazione di prova dell'ambiente demo. Leggila e conferma la presa visione.",
                "/notifiche", Pubblico.tenant(), true, true, null, "Amministrazione Demo"));
    }
}
