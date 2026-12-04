package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Tabelle dei ruoli per azienda: provisioning, isolamento (RLS) e vincoli (ADR 0035, voce 2.2). */
class RuoliAziendaTest extends TestIntegrazioneBase {

    @Autowired
    RuoliAziendaService ruoli;
    @Autowired
    AssicuraRuoliAvvio avvio;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
    }

    private int conta(UUID tenant, String tabella) {
        return ContestoTenant.callAs(tenant, () -> jdbc.queryForObject("SELECT count(*) FROM " + tabella,
                Integer.class));
    }

    private UUID ruolo(UUID tenant, String codice) {
        return ContestoTenant.callAs(tenant, () -> jdbc.queryForObject(
                "SELECT id FROM tenant_roles WHERE code = ?", UUID.class, codice));
    }

    @Test
    void creaIlRuoloDiSistemaEIModelliStandard() {
        List<String> creati = ContestoTenant.callAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        assertThat(creati).hasSize(1 + ModelliRuolo.STANDARD.size()).contains("admin", "proprieta", "capocantiere",
                "subappaltatore");
        assertThat(conta(tenantA, "tenant_roles")).isEqualTo(creati.size());
        // Il ruolo di sistema non ha righe di permessi: sono calcolati.
        assertThat(ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM tenant_role_permissions WHERE role_id = ?", Integer.class,
                ruolo(tenantA, "admin")))).isZero();
        List<String> permessi = ContestoTenant.callAs(tenantA, () -> jdbc.queryForList(
                "SELECT permission_code FROM tenant_role_permissions WHERE role_id = ?", String.class,
                ruolo(tenantA, "caposquadra")));
        assertThat(permessi).containsExactlyInAnyOrderElementsOf(ModelliRuolo.trova("caposquadra").orElseThrow().permessi());
        assertThat(conta(tenantA, "audit_ruoli")).isEqualTo(1);
    }

    @Test
    void eIdempotenteENonTocca_IRuoliPersonalizzati() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET customized = true WHERE code = 'operaio'"));
        List<String> secondaVolta = ContestoTenant.callAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        assertThat(secondaVolta).isEmpty();
        assertThat(conta(tenantA, "tenant_roles")).isEqualTo(1 + ModelliRuolo.STANDARD.size());
        assertThat(conta(tenantA, "audit_ruoli")).isEqualTo(1);
        assertThat(ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT customized FROM tenant_roles WHERE code = 'operaio'", Boolean.class))).isTrue();
    }

    @Test
    void unaziendaNonVedeIRuoliDiUnAltra() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        assertThat(conta(tenantB, "tenant_roles")).isZero();
        assertThat(conta(tenantB, "tenant_role_permissions")).isZero();
        assertThat(conta(tenantB, "audit_ruoli")).isZero();
        // Né può scrivere per conto di un'altra azienda.
        assertThatThrownBy(() -> ContestoTenant.runAs(tenantB, () -> jdbc.update(
                "INSERT INTO tenant_roles (id, tenant_id, code, label, kind) VALUES (?, ?, 'x-ruolo', 'X', 'custom')",
                UUID.randomUUID(), tenantA))).isInstanceOf(DataAccessException.class);
    }

    @Test
    void laConsoleVedeIRuoliDiTutteLeAziende() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        ContestoTenant.runAs(tenantB, () -> ruoli.assicuraRuoli(tenantB));
        Integer totale = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "SELECT count(*) FROM tenant_roles WHERE tenant_id IN (?, ?)", Integer.class, tenantA, tenantB));
        assertThat(totale).isEqualTo(2 * (1 + ModelliRuolo.STANDARD.size()));
    }

    @Test
    void ilRegistroEDiSolaAggiunta() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        int modificate = ContestoTenant.callAs(tenantA, () -> jdbc.update("UPDATE audit_ruoli SET actor = 'x'"));
        int cancellate = ContestoTenant.callAs(tenantA, () -> jdbc.update("DELETE FROM audit_ruoli"));
        assertThat(modificate).isZero();
        assertThat(cancellate).isZero();
        assertThat(conta(tenantA, "audit_ruoli")).isEqualTo(1);
    }

    @Test
    void unRuoloNonSiAssegnaAUtentiDiUnAltraAzienda() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        UUID ruoloA = ruolo(tenantA, "operaio");
        // La chiave esterna composta (tenant_id, role_id) lo impedisce anche alla console.
        assertThatThrownBy(() -> ContestoWorker.callAs("platform-admin", () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, 'utente-b', ?)", tenantB, ruoloA)))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void unRuoloAssegnatoNonSiCancella() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        UUID ruoloA = ruolo(tenantA, "operaio");
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, 'utente-a', ?)", tenantA, ruoloA));
        assertThatThrownBy(() -> ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "DELETE FROM tenant_roles WHERE id = ?", ruoloA))).isInstanceOf(DataAccessException.class);
    }

    @Test
    void eliminareUnaziendaConRuoliAssegnatiRiesce() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        UUID ruoloA = ruolo(tenantA, "operaio");
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, 'utente-a', ?)", tenantA, ruoloA));
        ContestoWorker.callAs("platform-admin", () -> jdbc.update("DELETE FROM tenants WHERE id = ?", tenantA));
        Integer rimasti = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "SELECT (SELECT count(*) FROM tenant_roles WHERE tenant_id = ?) "
                        + "+ (SELECT count(*) FROM user_roles WHERE tenant_id = ?)", Integer.class, tenantA, tenantA));
        assertThat(rimasti).isZero();
    }

    @Test
    void ilRunnerDiAvvioPredisponeLeAziendeEsistenti() {
        assertThat(conta(tenantB, "tenant_roles")).isZero();
        avvio.run(null);
        assertThat(conta(tenantB, "tenant_roles")).isEqualTo(1 + ModelliRuolo.STANDARD.size());
        avvio.run(null);
        assertThat(conta(tenantB, "audit_ruoli")).isEqualTo(1);
    }

    @Test
    void ilRiconciliatoreNonVedeLeAssegnazioni() {
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        Integer ruoliVisibili = ContestoWorker.callAs("riconciliatore-ruoli", () -> jdbc.queryForObject(
                "SELECT count(*) FROM tenant_roles WHERE tenant_id = ?", Integer.class, tenantA));
        Integer assegnazioniVisibili = ContestoWorker.callAs("riconciliatore-ruoli", () -> jdbc.queryForObject(
                "SELECT count(*) FROM user_roles", Integer.class));
        assertThat(ruoliVisibili).isEqualTo(1 + ModelliRuolo.STANDARD.size());
        assertThat(assegnazioniVisibili).isZero();
    }
}
