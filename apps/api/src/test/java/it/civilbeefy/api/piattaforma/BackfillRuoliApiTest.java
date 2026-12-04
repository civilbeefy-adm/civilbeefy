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
import it.civilbeefy.api.accesso.PermessiEffettiviService;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import it.civilbeefy.api.tenant.ContestoTenant;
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

/** Backfill dei ruoli dal provider al database (ADR 0035, voce 2.4): anteprima, applicazione e idempotenza. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class BackfillRuoliApiTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired RuoliAziendaService ruoli;
    @Autowired PermessiEffettiviService effettivi;
    @Autowired BackfillRuoliService servizio;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    UUID tenantId;
    String slug;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.roles.clear();
        identity.failList = false;
        tenantId = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        slug = "t-" + tenantId;
        ContestoTenant.runAs(tenantId, () -> ruoli.assicuraRuoli(tenantId));
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    String utente(String nome, String... ruoli) {
        return identity.createUser(tenantId, slug, new NuovoUtenteTenant(nome, nome + "@example.com", "N", "C",
                List.of(ruoli)), null).id();
    }

    JsonNode backfill(boolean apply) throws Exception {
        String body = mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", tenantId)
                        .param("apply", String.valueOf(apply)).with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    long conta(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    @Test
    void lAnteprimaNonScriveNulla() throws Exception {
        identity.saveRole(slug, slug + ".contabile", Set.of("home-numeri:view", "users:manage"));
        utente("u1", "operator", slug + ".contabile");
        utente("u2", "admin");
        long ruoliPrima = conta("select count(*) from tenant_roles where tenant_id = ?", tenantId);

        JsonNode r = backfill(false);

        assertThat(r.get("applicato").asBoolean()).isFalse();
        assertThat(r.get("ruoliNuovi").asInt()).isEqualTo(1);
        assertThat(r.get("assegnazioniNuove").asInt()).isEqualTo(3);
        assertThat(conta("select count(*) from tenant_roles where tenant_id = ?", tenantId)).isEqualTo(ruoliPrima);
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", tenantId)).isZero();
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'roles.backfill'",
                tenantId)).isZero();
    }

    @Test
    void applicaCreaRuoliEAssegnazioniEDiventaUnaRipetizioneVuota() throws Exception {
        identity.saveRole(slug, slug + ".contabile", Set.of("home-numeri:view", "users:manage"));
        String u1 = utente("u1", "operator", slug + ".contabile");
        utente("u2", "admin");

        JsonNode r = backfill(true);
        assertThat(r.get("ruoliNuovi").asInt()).isEqualTo(1);
        assertThat(r.get("assegnazioniNuove").asInt()).isEqualTo(3);
        assertThat(conta("select count(*) from tenant_role_permissions p join tenant_roles r on r.id = p.role_id "
                + "where r.tenant_id = ? and r.code = 'contabile' and r.kind = 'custom'", tenantId)).isEqualTo(2);
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", tenantId)).isEqualTo(3);
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'roles.backfill'",
                tenantId)).isEqualTo(1);
        // I permessi calcolati dal database comprendono ruolo standard e ruolo personalizzato.
        assertThat(effettivi.permessi(tenantId, u1)).contains("home-numeri:view", "users:manage", "assistant:use");

        JsonNode seconda = backfill(true);
        assertThat(seconda.get("ruoliNuovi").asInt()).isZero();
        assertThat(seconda.get("ruoliAggiornati").asInt()).isZero();
        assertThat(seconda.get("assegnazioniNuove").asInt()).isZero();
        assertThat(seconda.get("assegnazioniInvariate").asInt()).isEqualTo(3);
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'roles.backfill'",
                tenantId)).isEqualTo(1);
    }

    @Test
    void ilBackfillAllAvvioAllineaSenzaLaConsoleENonAnnullaLeModificheDelDatabase() {
        identity.saveRole(slug, slug + ".contabile", Set.of("home-numeri:view"));
        String u1 = utente("u1", "viewer", slug + ".contabile");
        BackfillRuoliAvvio avvio = new BackfillRuoliAvvio(servizio);

        assertThat(avvio.esegui()).isZero();
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", tenantId)).isEqualTo(2);
        assertThat(effettivi.permessi(tenantId, u1)).contains("home-numeri:view");
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'roles.backfill' "
                + "and actor_id = 'system'", tenantId)).isEqualTo(1);

        // L'azienda toglie un'assegnazione con la propria API (riga di audit): al riavvio non torna.
        ContestoWorker.callAs("platform-admin", () -> {
            jdbc.update("DELETE FROM user_roles WHERE tenant_id = ? AND user_id = ?", tenantId, u1);
            return jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action) "
                    + "VALUES (?, ?, 'x', 'tenant_admin', 'role.unassign')", UUID.randomUUID(), tenantId);
        });
        assertThat(avvio.esegui()).isZero();
        assertThat(conta("select count(*) from user_roles where tenant_id = ? and user_id = ?", tenantId, u1))
                .isZero();
    }

    @Test
    void ilBackfillAllAvvioContaLeAziendeNonLette() {
        identity.failList = true;
        assertThat(new BackfillRuoliAvvio(servizio).esegui()).isPositive();
    }

    @Test
    void riallineaIPermessiDiUnRuoloCambiatoNelProvider() throws Exception {
        identity.saveRole(slug, slug + ".contabile", Set.of("home-numeri:view"));
        utente("u1", "viewer", slug + ".contabile");
        backfill(true);

        identity.saveRole(slug, slug + ".contabile", Set.of("users:manage"));
        JsonNode r = backfill(true);

        assertThat(r.get("ruoliAggiornati").asInt()).isEqualTo(1);
        assertThat(conta("select count(*) from tenant_role_permissions p join tenant_roles r on r.id = p.role_id "
                + "where r.tenant_id = ? and r.code = 'contabile' and p.permission_code = 'users:manage'", tenantId))
                .isEqualTo(1);
        assertThat(conta("select count(*) from tenant_role_permissions p join tenant_roles r on r.id = p.role_id "
                + "where r.tenant_id = ? and r.code = 'contabile' and p.permission_code = 'home-numeri:view'",
                tenantId)).isZero();
    }

    @Test
    void unRuoloConIlNomeDiUnoStandardEUnConflittoENonSiImporta() throws Exception {
        identity.saveRole(slug, slug + ".manager", Set.of("users:manage"));
        utente("u3", "viewer", slug + ".manager");

        JsonNode r = backfill(true);

        assertThat(r.get("conflitti")).hasSize(1);
        assertThat(r.get("conflitti").get(0).asText()).startsWith("manager");
        assertThat(r.get("ruoliNuovi").asInt()).isZero();
        // L'utente riceve solo il ruolo base, mai il ruolo standard «manager» al posto di quello personalizzato.
        assertThat(conta("select count(*) from user_roles ur join tenant_roles r on r.id = ur.role_id "
                + "where ur.tenant_id = ? and r.code = 'manager'", tenantId)).isZero();
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", tenantId)).isEqualTo(1);
    }

    @Test
    void leAssegnazioniSoloNelDatabaseSiContanoENonSiCancellano() throws Exception {
        utente("u4", "viewer");
        ContestoWorker.callAs("platform-admin", () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT tenant_id, 'fantasma', id "
                        + "FROM tenant_roles WHERE tenant_id = ? AND code = 'operaio'", tenantId));

        JsonNode r = backfill(true);

        assertThat(r.get("assegnazioniSoloDatabase").asInt()).isEqualTo(1);
        assertThat(conta("select count(*) from user_roles where tenant_id = ? and user_id = 'fantasma'", tenantId))
                .isEqualTo(1);
    }

    @Test
    void serveUnAmministratoreDellaPiattaforma() throws Exception {
        mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", tenantId))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", tenantId)
                        .with(jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("x"))))
                .andExpect(status().is4xxClientError());
    }

    @Test
    void perTutteLeAziendeUnErroreNonFermaLeAltre() throws Exception {
        utente("u5", "viewer");
        String body = mvc.perform(post("/api/platform/roles/backfill").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode risultati = json.readTree(body);
        boolean trovata = false;
        for (JsonNode r : risultati) {
            if (r.get("tenantId").asText().equals(tenantId.toString())) {
                trovata = true;
                assertThat(r.get("rapporto").get("assegnazioniNuove").asInt()).isEqualTo(1);
            }
        }
        assertThat(trovata).isTrue();
    }

    @Test
    void iPermessiSconosciutiSiScartanoESiSegnalano() throws Exception {
        identity.saveRole(slug, slug + ".misto", Set.of("home-numeri:view", "zz:inesistente"));
        JsonNode r = backfill(true);
        assertThat(r.get("permessiSconosciuti")).hasSize(1);
        assertThat(r.get("permessiSconosciuti").get(0).asText()).isEqualTo("misto:zz:inesistente");
        assertThat(conta("select count(*) from tenant_role_permissions p join tenant_roles r on r.id = p.role_id "
                + "where r.tenant_id = ? and r.code = 'misto'", tenantId)).isEqualTo(1);
    }

    @Test
    void conTuttiIRuoliPredispostiAnteprimaEApplicazioneCoincidono() throws Exception {
        // Azienda senza ruoli di sistema e standard (non ancora predisposta).
        UUID nuova = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        String slugNuova = "t-" + nuova;
        identity.createUser(nuova, slugNuova, new NuovoUtenteTenant("n1", "n1@example.com", "N", "C",
                List.of("operator")), null);
        identity.createUser(nuova, slugNuova, new NuovoUtenteTenant("n2", "n2@example.com", "N", "C",
                List.of("admin")), null);

        JsonNode anteprima = json.readTree(mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", nuova)
                .with(admin())).andReturn().getResponse().getContentAsString());
        JsonNode applicato = json.readTree(mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", nuova)
                .param("apply", "true").with(admin())).andReturn().getResponse().getContentAsString());

        assertThat(anteprima.get("ruoliMancanti")).isEmpty();
        assertThat(anteprima.get("assegnazioniNuove").asInt()).isEqualTo(2);
        assertThat(applicato.get("assegnazioniNuove").asInt()).isEqualTo(2);
    }

    @Test
    void ilProviderNonRaggiungibileSegnalaLErroreNelRisultatoDellAzienda() throws Exception {
        identity.failList = true;
        String body = mvc.perform(post("/api/platform/roles/backfill").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        boolean trovata = false;
        for (JsonNode r : json.readTree(body)) {
            if (r.get("tenantId").asText().equals(tenantId.toString())) {
                trovata = true;
                assertThat(r.get("rapporto").isNull()).isTrue();
                assertThat(r.get("errore").asText()).contains("Provider di identità");
            }
        }
        assertThat(trovata).isTrue();
    }
}
