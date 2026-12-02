package it.civilbeefy.api;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.licenze.Licenza;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.tenant.TipoTenant;
import org.springframework.transaction.support.TransactionTemplate;

/** Crea tenant di test con la loro licenza, sempre nel contesto del tenant (RLS). */
public final class DatiDiTest {

    /** {@code entityType} di prova a cui si appendono allegati nei test: la base non ha entità di dominio. */
    public static final String ENTITA_DI_PROVA = "prova";

    private DatiDiTest() {
    }

    /**
     * Registra {@link #ENTITA_DI_PROVA} con {@code assistant:use} come permesso di lettura e di
     * scrittura: lo hanno {@code admin} e {@code operator}, non {@code viewer}, che ha però
     * {@code attachments:read} — il caso in cui il permesso generico non basta.
     */
    public static void registraEntitaDiProva() {
        PermessiEntitaDominio.registra(ENTITA_DI_PROVA,
                new PermessiEntitaDominio.PermessiEntita(Permesso.ASSISTANT_USE, Permesso.ASSISTANT_USE));
    }

    public static UUID createTenant(TransactionTemplate tx, TenantRepository tenants, LicenzaRepository licenses,
                                    String plan, Set<String> features, int aiQuota) {
        UUID tenantId = UUID.randomUUID();
        ContestoTenant.runAs(tenantId, () -> tx.executeWithoutResult(s -> {
            tenants.save(new Tenant(tenantId, "Tenant " + plan, "t-" + tenantId, TipoTenant.CUSTOMER));
            licenses.save(new Licenza(UUID.randomUUID(), tenantId, plan, 10, features, aiQuota,
                    Instant.now().minus(1, ChronoUnit.DAYS), Instant.now().plus(365, ChronoUnit.DAYS)));
        }));
        return tenantId;
    }
}
