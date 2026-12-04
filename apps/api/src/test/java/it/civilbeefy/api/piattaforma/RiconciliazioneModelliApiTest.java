package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** Riconciliazione dei modelli di ruolo dalla console (ADR 0035, voce 2.8): anteprima, applicazione, audit. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class RiconciliazioneModelliApiTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired RuoliAziendaService ruoli;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    UUID tenantId;

    @BeforeEach
    void setUp() {
        tenantId = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        ContestoWorker.callAs("platform-admin", () -> ruoli.assicuraRuoli(tenantId));
        sistema("UPDATE tenant_roles SET template_version = 1 WHERE tenant_id = ? AND code = 'manager'", tenantId);
        sistema("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) SELECT tenant_id, id, "
                + "'roles:manage' FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'", tenantId);
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    void sistema(String sql, Object... args) {
        ContestoWorker.callAs("platform-admin", () -> jdbc.update(sql, args));
    }

    long conta(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    JsonNode riconcilia(boolean apply) throws Exception {
        String body = mvc.perform(post("/api/platform/tenants/{id}/roles/reconcile", tenantId)
                        .param("apply", String.valueOf(apply)).with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    long auditPiattaforma() {
        return conta("SELECT count(*) FROM platform_audit WHERE tenant_id = ? AND action = 'roles.reconcile'",
                tenantId);
    }

    @Test
    void lAnteprimaNonScriveNulla() throws Exception {
        JsonNode r = riconcilia(false);

        assertThat(r.get("applicato").asBoolean()).isFalse();
        assertThat(r.get("ruoliAggiornati")).hasSize(1);
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'",
                tenantId)).isEqualTo(1);
        assertThat(auditPiattaforma()).isZero();
        assertThat(conta("SELECT count(*) FROM audit_ruoli WHERE tenant_id = ? AND action = 'template.upgrade'",
                tenantId)).isZero();
    }

    @Test
    void applicaEUnaSecondaEsecuzioneNonFaNulla() throws Exception {
        JsonNode r = riconcilia(true);

        assertThat(r.get("ruoliAggiornati").get(0).asText()).isEqualTo("manager");
        assertThat(conta("SELECT template_version FROM tenant_roles WHERE tenant_id = ? AND code = 'manager'",
                tenantId)).isEqualTo(2);
        assertThat(auditPiattaforma()).isEqualTo(1);
        // Il rapporto contiene solo codici e conteggi.
        assertThat(r.toString()).doesNotContain("adm-1");

        JsonNode seconda = riconcilia(true);
        assertThat(seconda.get("ruoliAggiornati")).isEmpty();
        assertThat(auditPiattaforma()).isEqualTo(1);
    }

    @Test
    void perTutteLeAziende() throws Exception {
        String body = mvc.perform(post("/api/platform/roles/reconcile").param("apply", "true").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        boolean trovata = false;
        for (JsonNode r : json.readTree(body)) {
            if (r.get("tenantId").asText().equals(tenantId.toString())) {
                trovata = true;
                assertThat(r.get("ruoliAggiornati")).hasSize(1);
            }
        }
        assertThat(trovata).isTrue();
    }

    @Test
    void aziendaInesistenteEUnaRichiestaSenzaPermessoSonoRifiutate() throws Exception {
        mvc.perform(post("/api/platform/tenants/{id}/roles/reconcile", UUID.randomUUID()).with(admin()))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/platform/tenants/{id}/roles/reconcile", tenantId))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/platform/tenants/{id}/roles/reconcile", tenantId)
                        .with(jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("x"))))
                .andExpect(status().is4xxClientError());
    }
}
