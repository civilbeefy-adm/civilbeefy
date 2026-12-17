package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RiconciliatoreModelli.Rapporto;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Riconciliatore dei modelli di ruolo (ADR 0035, voce 2.8): aggiornamento dei ruoli non personalizzati,
 * segnalazione e scelta (applica o ignora) per quelli personalizzati, idempotenza, isolamento tra aziende,
 * confini del worker e pulizia dei permessi tolti dal catalogo.
 *
 * <p>Il Manager è alla versione 2 del modello: per simulare un'azienda rimasta alla versione 1 si riporta il
 * ruolo alla v1 (con {@code roles:manage}, che la v1 concedeva).
 */
@AutoConfigureMockMvc
@Import(GestioneRuoliApiTest.UtentiFintiConfig.class)
class RiconciliatoreModelliTest extends TestIntegrazioneBase {

    static final MediaType JSON = MediaType.APPLICATION_JSON;

    @Autowired MockMvc mvc;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @Autowired RuoliAziendaService provisioning;
    @Autowired RiconciliatoreModelli riconciliatore;
    @Autowired CatalogoPermessi catalogo;

    UUID acme;
    UUID beta;

    @BeforeEach
    void setUp() {
        acme = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        beta = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : List.of(acme, beta)) {
            ContestoWorker.callAs("platform-admin", () -> provisioning.assicuraRuoli(t));
            sistema("INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT ?, 'ada', id FROM tenant_roles "
                    + "WHERE tenant_id = ? AND kind = 'system'", t, t);
            managerAllaV1(t);
        }
    }

    // ---------------------------------------------------------------- aiuti

    void sistema(String sql, Object... args) {
        ContestoWorker.callAs("platform-admin", () -> jdbc.update(sql, args));
    }

    long conta(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    String testo(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, String.class, args));
    }

    void managerAllaV1(UUID t) {
        sistema("UPDATE tenant_roles SET template_version = 1 WHERE tenant_id = ? AND code = 'manager'", t);
        sistema("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) SELECT tenant_id, id, "
                + "'roles:manage' FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", t);
    }

    void personalizzaManager(UUID t, String... permessi) {
        sistema("UPDATE tenant_roles SET customized = true WHERE tenant_id = ? AND code = 'manager'", t);
        sistema("DELETE FROM tenant_role_permissions WHERE tenant_id = ? AND role_id = "
                + "(SELECT id FROM tenant_roles WHERE tenant_id = ? AND code = 'manager')", t, t);
        for (String p : permessi) {
            sistema("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) SELECT tenant_id, id, ? "
                    + "FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", p, t);
        }
    }

    /** Permessi del modello attuale del Manager, con quelli implicati (come sono salvati nei ruoli). */
    Set<String> modelloManager() {
        return catalogo.conImplicati(ModelliRuolo.trova("manager").orElseThrow().permessi());
    }

    int versioneManager() {
        return ModelliRuolo.trova("manager").orElseThrow().versione();
    }

    Set<String> permessiManager(UUID t) {
        return Set.copyOf(ContestoWorker.callAs("platform-admin", () -> jdbc.queryForList(
                "SELECT permission_code FROM tenant_role_permissions p JOIN tenant_roles r ON r.id = p.role_id "
                        + "WHERE r.tenant_id = ? AND r.code = 'manager'", String.class, t)));
    }

    long audit(UUID t, String azione) {
        return conta("SELECT count(*) FROM audit_ruoli WHERE tenant_id = ? AND action = ?", t, azione);
    }

    // ---------------------------------------------------------------- non personalizzati

    @Test
    void aggiornaUnRuoloNonPersonalizzatoEScriveLAuditSenzaDuplicati() {
        long versionePrima = conta("SELECT version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", acme);

        Rapporto r = riconciliatore.azienda(acme, true);

        assertThat(r.ruoliAggiornati()).containsExactly("manager");
        assertThat(r.ruoliSegnalati()).isEmpty();
        assertThat(permessiManager(acme)).isEqualTo(modelloManager());
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", acme))
                .isEqualTo((long) versioneManager());
        assertThat(conta("SELECT version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", acme))
                .isEqualTo(versionePrima + 1);
        assertThat(audit(acme, "template.upgrade")).isEqualTo(1);
        assertThat(testo("SELECT source FROM audit_ruoli WHERE tenant_id = ? AND action = 'template.upgrade'", acme))
                .isEqualTo("system");
        assertThat(testo("SELECT details::text FROM audit_ruoli WHERE tenant_id = ? AND action = 'template.upgrade'",
                acme)).contains("roles:manage").contains("\"toVersion\"");

        Rapporto seconda = riconciliatore.azienda(acme, true);
        assertThat(seconda.haModifiche()).isFalse();
        assertThat(audit(acme, "template.upgrade")).isEqualTo(1);
    }

    @Test
    void lAnteprimaNonScriveNulla() {
        Rapporto r = riconciliatore.azienda(acme, false);

        assertThat(r.applicato()).isFalse();
        assertThat(r.ruoliAggiornati()).containsExactly("manager");
        assertThat(permessiManager(acme)).contains("roles:manage");
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", acme))
                .isEqualTo(1);
        assertThat(audit(acme, "template.upgrade")).isZero();
    }

    @Test
    void leAziendeSonoIsolate() {
        riconciliatore.azienda(acme, true);

        assertThat(permessiManager(beta)).contains("roles:manage");
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", beta))
                .isEqualTo(1);
        assertThat(audit(beta, "template.upgrade")).isZero();
    }

    // ---------------------------------------------------------------- personalizzati

    @Test
    void unRuoloPersonalizzatoSiSegnalaUnaVoltaENonSiTocca() {
        personalizzaManager(acme, "users:manage", "cantieri-elenco:view");

        Rapporto r = riconciliatore.azienda(acme, true);

        assertThat(r.ruoliAggiornati()).isEmpty();
        assertThat(r.ruoliSegnalati()).containsExactly("manager");
        assertThat(permessiManager(acme)).containsExactlyInAnyOrder("users:manage", "cantieri-elenco:view");
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", acme))
                .isEqualTo(1);
        assertThat(audit(acme, "template.flagged")).isEqualTo(1);
        assertThat(audit(acme, "template.upgrade")).isZero();

        assertThat(riconciliatore.azienda(acme, true).haModifiche()).isFalse();
        assertThat(audit(acme, "template.flagged")).isEqualTo(1);
    }

    @Test
    void laDifferenzaEVisibileAllAmministratoreEPuoEssereApplicata() throws Exception {
        personalizzaManager(acme, "users:manage", "cantieri-elenco:view");
        riconciliatore.azienda(acme, true);

        Set<String> aggiunti = new java.util.TreeSet<>(modelloManager());
        aggiunti.removeAll(Set.of("users:manage", "cantieri-elenco:view"));
        mvc.perform(get("/api/roles").with(ada(acme)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='manager')].templateUpdate.version").value(versioneManager()))
                .andExpect(jsonPath("$[?(@.code=='manager')].templateUpdate.added", org.hamcrest.Matchers.hasItem(
                        org.hamcrest.Matchers.containsInAnyOrder(aggiunti.toArray(String[]::new)))))
                .andExpect(jsonPath("$[?(@.code=='manager')].templateUpdate.removed", org.hamcrest.Matchers.hasItem(
                        org.hamcrest.Matchers.contains("users:manage"))));

        mvc.perform(put("/api/roles/manager/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"apply\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.customized").value(false))
                .andExpect(jsonPath("$.templateVersion").value(versioneManager()))
                .andExpect(jsonPath("$.templateUpdate").doesNotExist());
        assertThat(permessiManager(acme)).isEqualTo(modelloManager());
        assertThat(testo("SELECT source FROM audit_ruoli WHERE tenant_id = ? AND action = 'template.apply'", acme))
                .isEqualTo("tenant_admin");

        // Ripetuta: nessuna modifica e nessuna riga di audit in più.
        mvc.perform(put("/api/roles/manager/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"apply\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isOk());
        assertThat(audit(acme, "template.apply")).isEqualTo(1);
        // L'altra azienda non è toccata.
        assertThat(permessiManager(beta)).contains("roles:manage");
    }

    @Test
    void ignorareRicordaLaSceltaPerQuellaVersione() throws Exception {
        personalizzaManager(acme, "users:manage");
        riconciliatore.azienda(acme, true);

        mvc.perform(put("/api/roles/manager/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"ignore\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.customized").value(true))
                .andExpect(jsonPath("$.templateVersion").value(1))
                .andExpect(jsonPath("$.templateUpdate").doesNotExist());
        mvc.perform(put("/api/roles/manager/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"ignore\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isOk());

        assertThat(audit(acme, "template.ignore")).isEqualTo(1);
        assertThat(permessiManager(acme)).containsExactly("users:manage");
        mvc.perform(get("/api/roles").with(ada(acme)))
                .andExpect(jsonPath("$[?(@.code=='manager')].templateUpdate", org.hamcrest.Matchers.contains(
                        org.hamcrest.Matchers.nullValue())));
        // Il riconciliatore non lo ripresenta.
        assertThat(riconciliatore.azienda(acme, true).haModifiche()).isFalse();
        assertThat(audit(acme, "template.flagged")).isEqualTo(1);
    }

    @Test
    void unaVersioneDiversaDaQuellaCorrenteDelModelloEUnConflitto() throws Exception {
        personalizzaManager(acme, "users:manage");
        mvc.perform(put("/api/roles/manager/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"apply\",\"templateVersion\":1}"))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/roles/operaio/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"apply\",\"templateVersion\":"
                                + ModelliRuolo.trova("operaio").orElseThrow().versione() + "}"))
                .andExpect(status().isOk()); // già alla versione del modello: nessuna decisione, nessuna modifica
        mvc.perform(put("/api/roles/admin/template-update").with(ada(acme)).contentType(JSON)
                        .content("{\"action\":\"apply\",\"templateVersion\":1}"))
                .andExpect(status().isConflict());
        assertThat(audit(acme, "template.apply")).isZero();
    }

    @Test
    void applicareNonDaPiuPermessiDiQuelliCheSiHanno() throws Exception {
        personalizzaManager(acme, "users:manage");
        riconciliatore.azienda(acme, true);

        mvc.perform(put("/api/roles/manager/template-update")
                        .with(JwtDiTest.person(acme, "bob", "Bob", "bob@example.com", "roles:manage"))
                        .contentType(JSON).content("{\"action\":\"apply\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isForbidden());
        assertThat(permessiManager(acme)).containsExactly("users:manage");
        // Ignorare non concede nulla: ammesso.
        mvc.perform(put("/api/roles/manager/template-update")
                        .with(JwtDiTest.person(acme, "bob", "Bob", "bob@example.com", "roles:manage"))
                        .contentType(JSON).content("{\"action\":\"ignore\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isOk());
    }

    @Test
    void servePermessoRolesManage() throws Exception {
        mvc.perform(put("/api/roles/manager/template-update").with(JwtDiTest.user(acme, "operator"))
                        .contentType(JSON).content("{\"action\":\"apply\",\"templateVersion\":" + versioneManager() + "}"))
                .andExpect(status().isForbidden());
    }

    // ---------------------------------------------------------------- permessi tolti dal catalogo, worker

    @Test
    void unPermessoToltoDalCatalogoSiCancellaDaiRuoliENonEntranoPermessiNuovi() {
        sistema("INSERT INTO tenant_roles (id, tenant_id, code, label, kind) VALUES (gen_random_uuid(), ?, 'posa', "
                + "'Posa', 'custom')", acme);
        sistema("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) SELECT tenant_id, id, "
                + "'vecchio:permesso' FROM tenant_roles WHERE tenant_id = ? AND code IN ('posa', 'operaio')", acme);
        sistema("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) SELECT tenant_id, id, "
                + "'cantieri-elenco:view' FROM tenant_roles WHERE tenant_id = ? AND code = 'posa'", acme);

        Rapporto r = riconciliatore.azienda(acme, true);

        assertThat(r.permessiRimossi()).isEqualTo(2);
        assertThat(conta("SELECT count(*) FROM tenant_role_permissions WHERE tenant_id = ? "
                + "AND permission_code = 'vecchio:permesso'", acme)).isZero();
        // Il ruolo personalizzato conserva ciò che aveva, nient'altro.
        assertThat(conta("SELECT count(*) FROM tenant_role_permissions p JOIN tenant_roles r ON r.id = p.role_id "
                + "WHERE r.tenant_id = ? AND r.code = 'posa'", acme)).isEqualTo(1);
        assertThat(audit(acme, "catalog.cleanup")).isEqualTo(1);
        assertThat(riconciliatore.azienda(acme, true).permessiRimossi()).isZero();
        assertThat(audit(acme, "catalog.cleanup")).isEqualTo(1);
    }

    @Test
    void unModelloMancanteArrivaAllAzienda() {
        sistema("DELETE FROM user_roles WHERE tenant_id = ?", acme);
        sistema("DELETE FROM tenant_roles WHERE tenant_id = ? AND code = 'operaio'", acme);

        Rapporto anteprima = riconciliatore.azienda(acme, false);
        assertThat(anteprima.ruoliAggiunti()).containsExactly("operaio");
        assertThat(conta("SELECT count(*) FROM tenant_roles WHERE tenant_id = ? AND code = 'operaio'", acme)).isZero();

        assertThat(riconciliatore.azienda(acme, true).ruoliAggiunti()).containsExactly("operaio");
        assertThat(conta("SELECT count(*) FROM tenant_roles WHERE tenant_id = ? AND code = 'operaio'", acme)).isOne();
    }

    @Test
    void ilWorkerNonVedeLeAssegnazioniENonCancellaIRuoli() {
        assertThat(conta("SELECT count(*) FROM user_roles WHERE tenant_id = ?", acme)).isOne();
        ContestoWorker.callAs(RiconciliatoreModelli.WORKER, () -> {
            assertThat(jdbc.queryForObject("SELECT count(*) FROM user_roles", Long.class)).isZero();
            assertThatThrownBy(() -> jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                    + "SELECT tenant_id, 'x', id FROM tenant_roles WHERE tenant_id = ? AND code = 'operaio'", acme))
                    .isInstanceOf(DataAccessException.class);
            // Nessuna policy di DELETE su tenant_roles: la RLS non lascia cancellare nulla.
            assertThat(jdbc.update("DELETE FROM tenant_roles WHERE tenant_id = ?", acme)).isZero();
            return null;
        });
        assertThat(conta("SELECT count(*) FROM tenant_roles WHERE tenant_id = ?", acme)).isPositive();
    }

    // ---------------------------------------------------------------- aiuti JWT

    org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor ada(
            UUID tenant) {
        return JwtDiTest.person(tenant, "ada", "Ada Lovelace", "ada@example.com", "admin");
    }
}
