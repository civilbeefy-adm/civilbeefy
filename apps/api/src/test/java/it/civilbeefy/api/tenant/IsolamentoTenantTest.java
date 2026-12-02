package it.civilbeefy.api.tenant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.Allegato;
import it.civilbeefy.api.allegati.AllegatoRepository;
import it.civilbeefy.api.licenze.LicenzaRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Verifica che la Row Level Security isoli i dati di due tenant. Il dominio non c'è: lo si prova
 * su {@code prova_isolamento} (migrazione solo-test V9000, stessa struttura di una entità di
 * dominio) e sulle tabelle della base. Una nuova entità di dominio aggiunge qui il suo caso.
 */
@AutoConfigureMockMvc
class IsolamentoTenantTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    AllegatoRepository attachments;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;
    UUID rigaA;
    UUID rigaB;

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        rigaA = UUID.randomUUID();
        rigaB = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> inserisci(rigaA, tenantA, "Riga A"));
        ContestoTenant.runAs(tenantB, () -> inserisci(rigaB, tenantB, "Riga B"));
    }

    private void inserisci(UUID id, UUID tenantId, String nome) {
        jdbc.update("INSERT INTO prova_isolamento (id, tenant_id, nome) VALUES (?, ?, ?)", id, tenantId, nome);
    }

    private List<UUID> righeVisibili() {
        return jdbc.queryForList("SELECT id FROM prova_isolamento", UUID.class);
    }

    @Test
    void applicationRoleIsNotSuperuserAndCannotBypassRls() {
        Boolean bypass = jdbc.queryForObject(
                "select rolsuper or rolbypassrls from pg_roles where rolname = current_user", Boolean.class);
        assertThat(bypass).isFalse();
    }

    @Test
    void eachTenantSeesOnlyItsOwnRows() {
        List<UUID> seenByA = ContestoTenant.callAs(tenantA, this::righeVisibili);
        List<UUID> seenByB = ContestoTenant.callAs(tenantB, this::righeVisibili);

        assertThat(seenByA).containsExactly(rigaA);
        assertThat(seenByB).containsExactly(rigaB);
        assertThat(ContestoTenant.callAs(tenantA, () -> tenants.findAll()))
                .extracting(Tenant::getId).containsExactly(tenantA);
    }

    @Test
    void withoutTenantNothingIsVisible() {
        assertThat(ContestoTenant.current()).isEmpty();
        assertThat(righeVisibili()).isEmpty();
        assertThat(tenants.findAll()).isEmpty();
    }

    @Test
    void cannotWriteRowsOfAnotherTenant() {
        assertThatThrownBy(() -> ContestoTenant.runAs(tenantA, () -> inserisci(UUID.randomUUID(), tenantB, "Intruso")))
                .hasStackTraceContaining("row-level security");
    }

    /** Come {@link #eachTenantSeesOnlyItsOwnRows}, ma su {@code attachments}, tabella della base. */
    @Test
    void attachmentsAreIsolatedByTenant() {
        UUID attachmentA = UUID.randomUUID();
        UUID attachmentB = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> attachments.save(new Allegato(attachmentA, tenantA, "prova",
                UUID.randomUUID(), "foto.jpg", "image/jpeg", 1024, "a".repeat(64), "key-a", "u-a")));
        ContestoTenant.runAs(tenantB, () -> attachments.save(new Allegato(attachmentB, tenantB, "prova",
                UUID.randomUUID(), "foto.jpg", "image/jpeg", 1024, "b".repeat(64), "key-b", "u-b")));

        List<Allegato> seenByA = ContestoTenant.callAs(tenantA, attachments::findAll);
        assertThat(seenByA).extracting(Allegato::getId).containsExactly(attachmentA);
        assertThatThrownBy(() -> ContestoTenant.runAs(tenantA, () -> attachments.save(new Allegato(
                UUID.randomUUID(), tenantB, "prova", UUID.randomUUID(), "intruso.jpg", "image/jpeg", 1,
                "c".repeat(64), "key-c", "u-a"))))
                .hasStackTraceContaining("row-level security");
    }

    @Test
    void entitlementsEndpointReturnsDataOfTheTokenTenant() throws Exception {
        mvc.perform(get("/api/entitlements").with(jwt().jwt(j -> j.claim("tenant_id", tenantA.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan").value("base"));
        mvc.perform(get("/api/entitlements").with(jwt().jwt(j -> j.claim("tenant_id", tenantB.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan").value("pro"))
                .andExpect(jsonPath("$.features[0]").value("aiAssistant"));
    }

    @Test
    void requestsWithoutValidTokenOrTenantAreRejected() throws Exception {
        mvc.perform(get("/api/entitlements")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/entitlements").with(jwt())).andExpect(status().isForbidden());
        mvc.perform(get("/api/entitlements").with(jwt().jwt(j -> j.claim("tenant_id", "non-un-uuid"))))
                .andExpect(status().isForbidden());
    }
}
