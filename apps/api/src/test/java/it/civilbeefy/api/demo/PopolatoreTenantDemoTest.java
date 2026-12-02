package it.civilbeefy.api.demo;

import static it.civilbeefy.api.demo.PopolatoreTenantDemo.DEMO_TENANT_ID;
import static org.assertj.core.api.Assertions.assertThat;

import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.tenant.TipoTenant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

@TestPropertySource(properties = "civil-beefy.demo.enabled=true")
class PopolatoreTenantDemoTest extends TestIntegrazioneBase {

    @Autowired
    PopolatoreTenantDemo seeder;
    @Autowired
    TenantRepository tenants;
    @Autowired
    AbilitazioniService entitlements;

    @Test
    void seedsDemoTenantAndResetRestoresInitialData() {
        ContestoTenant.runAs(DEMO_TENANT_ID, () -> {
            assertThat(tenants.findById(DEMO_TENANT_ID)).map(Tenant::getKind).contains(TipoTenant.DEMO);
            assertThat(entitlements.current().plan()).isEqualTo("demo");
        });

        seeder.reset();

        ContestoTenant.runAs(DEMO_TENANT_ID, () -> {
            assertThat(tenants.findById(DEMO_TENANT_ID)).map(Tenant::getKind).contains(TipoTenant.DEMO);
            assertThat(entitlements.current().plan()).isEqualTo("demo");
        });
    }
}
