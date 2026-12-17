package it.civilbeefy.api.maestranze;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.accesso.VerificaUtentiAzienda;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * La nomina a caposquadra dà all'utente collegato il ruolo «caposquadra», la revoca lo toglie (voce 1.12s, ADR 0066
 * punto 9): azione di sistema, solo quel ruolo, solo utenti dell'azienda.
 */
@AutoConfigureMockMvc
@Import(RuoloCaposquadraTest.UtentiPerAziendaConfig.class)
class RuoloCaposquadraTest extends TestIntegrazioneBase {

    /** Utenti dell'identità finta, per azienda: un utente esiste solo nell'azienda in cui è registrato qui. */
    static final Map<UUID, Set<String>> UTENTI = new ConcurrentHashMap<>();

    @TestConfiguration
    static class UtentiPerAziendaConfig {
        @Bean
        @Primary
        VerificaUtentiAzienda utentiPerAzienda() {
            return (tenant, utente) -> UTENTI.getOrDefault(tenant, Set.of()).contains(utente);
        }
    }

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    RuoliAziendaService ruoliAzienda;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;
    UUID sito;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoliAzienda.assicuraRuoli(t));
            ruolo(t, "u-admin", "admin");
            ruolo(t, "u-cc", "capocantiere");
        }
        UTENTI.put(tenantA, Set.of("u-op", "u-amm", "u-altro"));
        UTENTI.put(tenantB, Set.of("u-b"));
        ruolo(tenantA, "u-op", "operaio");
        ruolo(tenantA, "u-amm", "amministrativo");
        ruolo(tenantA, "u-altro", "operaio");
        sito = cantiere(tenantA);
    }

    private void ruolo(UUID tenant, String utente, String codice) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?", utente, tenant, codice));
    }

    private List<String> ruoliDi(UUID tenant, String utente) {
        return ContestoTenant.callAs(tenant, () -> jdbc.queryForList("""
                SELECT r.code FROM user_roles ur JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = ? AND ur.user_id = ? ORDER BY r.code
                """, String.class, tenant, utente));
    }

    /** Il capocantiere: gestisce il personale, ma non ha tutti i permessi del ruolo caposquadra. */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com",
                "maestranze-elenco:view", "maestranze-elenco:edit");
    }

    private ResultActions salva(UUID tenant, UUID id, String extra) throws Exception {
        return mvc.perform(put("/api/workers/" + id).with(capocantiere(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"kind":"company","firstName":"Mario","lastName":"Rossi","qualification":"Operaio",
                         "hourlyCost":20,"active":true%s}
                        """.formatted(extra)));
    }

    private String capo(String utente) {
        return ",\"teamLeader\":true,\"siteId\":\"" + sito + "\"" + (utente == null ? "" : ",\"userId\":\"" + utente + "\"");
    }

    /** Cantiere con u-cc responsabile: il capocantiere ha ambito «assegnati». */
    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin"))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                         "managerId":"u-cc","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                        """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    @Test
    void anOperaioBecomesCaposquadraAndGoesBackOnRevoke() throws Exception {
        UUID p = UUID.randomUUID();
        salva(tenantA, p, ",\"userId\":\"u-op\"").andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-op")).containsExactly("operaio");

        salva(tenantA, p, capo("u-op")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-op")).containsExactly("caposquadra");
        // Azione di sistema, con chi ha nominato come attore.
        List<Map<String, Object>> audit = ContestoTenant.callAs(tenantA, () -> jdbc.queryForList(
                "SELECT actor, source, action, role_code, details->>'reason' AS reason FROM audit_ruoli "
                        + "WHERE tenant_id = ? AND target_user = 'u-op' ORDER BY action", tenantA));
        assertThat(audit).hasSize(2).allSatisfy(r -> {
            assertThat(r.get("actor")).isEqualTo("u-cc");
            assertThat(r.get("source")).isEqualTo("system");
            assertThat(r.get("reason")).isEqualTo("team_leader");
        });

        // Ripetere la stessa nomina (outbox che reinvia) non cambia nulla.
        salva(tenantA, p, capo("u-op")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-op")).containsExactly("caposquadra");

        salva(tenantA, p, ",\"siteId\":\"" + sito + "\",\"userId\":\"u-op\"").andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-op")).containsExactly("operaio");
    }

    @Test
    void whoHasOtherRolesKeepsThem() throws Exception {
        UUID p = UUID.randomUUID();
        salva(tenantA, p, capo("u-amm")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-amm")).containsExactly("amministrativo", "caposquadra");

        salva(tenantA, p, ",\"userId\":\"u-amm\"").andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-amm")).containsExactly("amministrativo");
    }

    @Test
    void deletingOrChangingTheLinkedUserMovesTheRole() throws Exception {
        UUID p = UUID.randomUUID();
        salva(tenantA, p, capo("u-op")).andExpect(status().isOk());
        salva(tenantA, p, capo("u-altro")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-op")).containsExactly("operaio");
        assertThat(ruoliDi(tenantA, "u-altro")).containsExactly("caposquadra");

        mvc.perform(delete("/api/workers/" + p).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        assertThat(ruoliDi(tenantA, "u-altro")).containsExactly("operaio");
    }

    @Test
    void aCardWithoutUserGivesNoRole() throws Exception {
        salva(tenantA, UUID.randomUUID(), capo(null)).andExpect(status().isOk());
        Integer scritture = ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM audit_ruoli WHERE tenant_id = ? AND details->>'reason' = 'team_leader'", Integer.class,
                tenantA));
        assertThat(scritture).isZero();
    }

    @Test
    void aUserOfAnotherCompanyGetsNoRole() throws Exception {
        salva(tenantA, UUID.randomUUID(), capo("u-b")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-b")).isEmpty();
        assertThat(ruoliDi(tenantB, "u-b")).isEmpty();
        // Nemmeno un identificativo inventato.
        salva(tenantA, UUID.randomUUID(), capo("u-inventato")).andExpect(status().isOk());
        assertThat(ruoliDi(tenantA, "u-inventato")).isEmpty();
    }
}
