package it.civilbeefy.api.accesso;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Con la sorgente {@code db} (ADR 0035, voce 2.9) un'azienda senza alcun titolare del ruolo di sistema non ha
 * nessuno che possa gestire ruoli e utenti. All'avvio le conta e le segnala (solo conteggio e id, mai nomi) e
 * pubblica il gauge {@code civilbeefy.permessi.aziende_senza_titolare}. Non blocca mai l'avvio: il rimedio è
 * l'assegnazione dalla console di piattaforma. Con le altre sorgenti non fa nulla.
 */
@Component
class ControlloTitolariAvvio {

    private static final Logger log = LoggerFactory.getLogger(ControlloTitolariAvvio.class);

    private final JdbcTemplate jdbc;
    private final SicurezzaProperties sicurezza;
    private final AtomicInteger senzaTitolare = new AtomicInteger();

    ControlloTitolariAvvio(JdbcTemplate jdbc, SicurezzaProperties sicurezza, MeterRegistry metriche) {
        this.jdbc = jdbc;
        this.sicurezza = sicurezza;
        Gauge.builder("civilbeefy.permessi.aziende_senza_titolare", senzaTitolare, AtomicInteger::get)
                .description("Aziende senza titolari del ruolo di sistema (sorgente db, calcolato all'avvio)")
                .register(metriche);
    }

    /** A avvio completato, dopo i runner che predispongono i ruoli (non c'è un ordine tra i runner). */
    @EventListener(ApplicationReadyEvent.class)
    void controlla() {
        if (sicurezza.sorgentePermessi() != SorgentePermessi.DB) {
            return;
        }
        try {
            List<UUID> aziende = ContestoWorker.callAs("platform-admin",
                    () -> jdbc.queryForList("SELECT id FROM tenants", UUID.class));
            List<UUID> senza = new ArrayList<>();
            for (UUID tenantId : aziende) {
                Integer titolari = ContestoTenant.callAs(tenantId, () -> jdbc.queryForObject("""
                        SELECT count(*) FROM user_roles ur
                        JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                        WHERE ur.tenant_id = ? AND r.kind = 'system'
                        """, Integer.class, tenantId));
                if (titolari == null || titolari == 0) {
                    senza.add(tenantId);
                }
            }
            senzaTitolare.set(senza.size());
            if (!senza.isEmpty()) {
                log.warn("Sorgente permessi db: {} aziende senza titolare del ruolo di sistema (id: {}). "
                        + "Eseguire il backfill o assegnare il ruolo dalla console.", senza.size(), senza);
            }
        } catch (RuntimeException e) {
            // Controllo informativo: non deve mai impedire l'avvio.
            log.error("Controllo dei titolari del ruolo di sistema non riuscito", e);
        }
    }
}
