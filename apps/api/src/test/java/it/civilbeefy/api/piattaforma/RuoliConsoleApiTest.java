package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Ruoli e assegnazioni dalla console di piattaforma sul database (ADR 0035, voce 2.6): solo {@code platform-admin},
 * isolamento tra aziende, ultimo titolare, rimedio di emergenza, audit con origine fissa, idempotenza, cache.
 */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class RuoliConsoleApiTest extends TestIntegrazioneBase {

    static final MediaType JSON = MediaType.APPLICATION_JSON;

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @Autowired RuoliAziendaService ruoli;
    @Autowired PermessiEffettiviService effettivi;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    UUID acme;
    UUID beta;
    String slugAcme;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.roles.clear();
        identity.sessionsClosedFor.clear();
        acme = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        beta = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        slugAcme = "t-" + acme;
        for (UUID t : List.of(acme, beta)) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
        }
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    String utente(UUID tenant, String nome, String... ruoliBase) {
        return identity.createUser(tenant, "t-" + tenant, new NuovoUtenteTenant(nome, nome + "@example.com", "N", "C",
                List.of(ruoliBase)), null).id();
    }

    /** Fa di {@code utente} un titolare del ruolo di sistema direttamente nel database. */
    void titolare(UUID tenant, String utente) {
        ContestoWorker.callAs("platform-admin", () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT tenant_id, ?, id FROM tenant_roles "
                        + "WHERE tenant_id = ? AND kind = 'system'", utente, tenant));
    }

    long conta(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    void salva(UUID tenant, String nome, String... permessi) throws Exception {
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", tenant, nome).with(admin()).contentType(JSON)
                .content("{\"permissions\":[\"" + String.join("\",\"", permessi) + "\"]}")).andExpect(status().isOk());
    }

    void assegna(UUID tenant, String ruolo, String utente, int stato) throws Exception {
        mvc.perform(put("/api/platform/tenants/{id}/roles/{r}/users/{u}", tenant, ruolo, utente).with(admin()))
                .andExpect(status().is(stato));
    }

    void togli(UUID tenant, String ruolo, String utente, int stato) throws Exception {
        mvc.perform(delete("/api/platform/tenants/{id}/roles/{r}/users/{u}", tenant, ruolo, utente).with(admin()))
                .andExpect(status().is(stato));
    }

    // ------------------------------------------------------------ accesso

    @Test
    void soloLAmministratoreDiPiattaformaEntraSenzaTokenEDaDipendente() throws Exception {
        String u = utente(acme, "u1", "viewer");
        var dipendente = JwtDiTest.person(acme, "ada", "Ada", "ada@example.com", "admin");
        for (var richiesta : List.of(
                get("/api/platform/tenants/{id}/roles/assignments", acme),
                put("/api/platform/tenants/{id}/roles/operaio/users/{u}", acme, u),
                delete("/api/platform/tenants/{id}/roles/operaio/users/{u}", acme, u),
                post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).contentType(JSON)
                        .content("{\"confirm\":true}"),
                put("/api/platform/tenants/{id}/roles/nuovo", acme).contentType(JSON)
                        .content("{\"permissions\":[\"cantieri-elenco:view\"]}"),
                delete("/api/platform/tenants/{id}/roles/nuovo", acme))) {
            mvc.perform(richiesta).andExpect(status().isUnauthorized());
            mvc.perform(richiesta.with(dipendente)).andExpect(status().isForbidden());
        }
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", acme)).isZero();
    }

    // ------------------------------------------------------------ ruoli

    @Test
    void creaModificaEliminaScriveSoloNelDatabaseConOrigineFissaEAuditSenzaDatiPersonali() throws Exception {
        mvc.perform(put("/api/platform/tenants/{id}/roles/{n}", acme, "posa").with(admin()).contentType(JSON)
                        // «source» nella richiesta non conta: l'origine è una costante del servizio.
                        .content("{\"permissions\":[\"cantieri-elenco:view\",\"maestranze-ore:view\"],\"source\":\"tenant_admin\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("posa"))
                .andExpect(jsonPath("$.permissions.length()").value(2));
        salva(acme, "posa", "cantieri-elenco:view");
        mvc.perform(get("/api/platform/tenants/{id}/roles", acme).with(admin()))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].name").value("posa"))
                .andExpect(jsonPath("$[0].permissions[0]").value("cantieri-elenco:view"));
        // Il provider non è toccato (nessun composito, nessuna sessione chiusa).
        assertThat(identity.roles).isEmpty();
        assertThat(identity.sessionsClosedFor).isEmpty();

        mvc.perform(delete("/api/platform/tenants/{id}/roles/{n}", acme, "posa").with(admin()))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/platform/tenants/{id}/roles/{n}", acme, "posa").with(admin()))
                .andExpect(status().isNoContent());

        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and source = 'platform_admin' "
                + "and actor = 'adm-1' and action in ('role.create','role.update','role.delete')", acme)).isEqualTo(3);
        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and source <> 'platform_admin' "
                + "and action <> 'bootstrap'", acme)).isZero();
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'role.delete'", acme))
                .isEqualTo(1);
        // Né il registro dei ruoli né quello di piattaforma contengono nomi o email degli amministratori.
        String testo = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "select coalesce(string_agg(details::text, ' '), '') from audit_ruoli where tenant_id = ?",
                String.class, acme));
        assertThat(testo).doesNotContain("Ada Admin").doesNotContain("@");
    }

    @Test
    void ilRuoloDiSistemaNonSiModificaEGliStandardNonSiEliminano() throws Exception {
        mvc.perform(put("/api/platform/tenants/{id}/roles/admin", acme).with(admin()).contentType(JSON)
                .content("{\"permissions\":[\"cantieri-elenco:view\"]}")).andExpect(status().isConflict());
        mvc.perform(delete("/api/platform/tenants/{id}/roles/operator", acme).with(admin()))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/platform/tenants/{id}/roles/admin", acme).with(admin()))
                .andExpect(status().isConflict());
        mvc.perform(put("/api/platform/tenants/{id}/roles/operator", acme).with(admin()).contentType(JSON)
                .content("{\"permissions\":[\"cantieri-elenco:view\"]}")).andExpect(status().isConflict());
        // Un permesso fuori catalogo non entra.
        mvc.perform(put("/api/platform/tenants/{id}/roles/posa", acme).with(admin()).contentType(JSON)
                .content("{\"permissions\":[\"platform:admin\"]}")).andExpect(status().isBadRequest());
    }

    @Test
    void unRuoloDiUnAziendaNonSiVedeNeSiAssegnaInUnAltra() throws Exception {
        salva(acme, "posa", "cantieri-elenco:view");
        String uBeta = utente(beta, "b1", "viewer");
        mvc.perform(get("/api/platform/tenants/{id}/roles", beta).with(admin()))
                .andExpect(jsonPath("$.length()").value(0));
        assignaNonTrovato(beta, "posa", uBeta);
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", beta)).isZero();
        // Né si può assegnare a chi, nel provider, appartiene a un'altra azienda.
        mvc.perform(put("/api/platform/tenants/{id}/roles/operaio/users/{u}", acme, uBeta).with(admin()))
                .andExpect(status().isNotFound());
    }

    private void assignaNonTrovato(UUID tenant, String ruolo, String utente) throws Exception {
        assegna(tenant, ruolo, utente, 404);
    }

    // ------------------------------------------------------------ assegnazioni e cache

    @Test
    void assegnareETogliereEIdempotenteEAggiornaSubitoLaCache() throws Exception {
        salva(acme, "squadra", "maestranze-ore:view", "cantieri-elenco:view");
        String u = utente(acme, "u1", "viewer");
        assertThat(effettivi.permessi(acme, u)).isEmpty(); // riempie la cache
        assegna(acme, "squadra", u, 204);
        assegna(acme, "squadra", u, 204);
        assertThat(effettivi.permessi(acme, u)).containsExactlyInAnyOrder("maestranze-ore:view", "cantieri-elenco:view");
        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and action = 'role.assign' "
                + "and source = 'platform_admin' and target_user = ?", acme, u)).isEqualTo(1);

        // Modificare la definizione espelle la cache dell'azienda.
        mvc.perform(put("/api/platform/tenants/{id}/roles/squadra", acme).with(admin()).contentType(JSON)
                .content("{\"permissions\":[\"cantieri-elenco:view\"]}")).andExpect(status().isOk());
        assertThat(effettivi.permessi(acme, u)).containsExactly("cantieri-elenco:view");

        togli(acme, "squadra", u, 204);
        togli(acme, "squadra", u, 204);
        assertThat(effettivi.permessi(acme, u)).isEmpty();
        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and action = 'role.unassign'", acme))
                .isEqualTo(1);
        // Una scrittura per ruolo e azienda: l'assegnazione compare nel registro di piattaforma una volta.
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'role.assign'", acme))
                .isEqualTo(1);
        mvc.perform(get("/api/platform/tenants/{id}/roles/assignments", acme).with(admin()))
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void unRuoloAssegnatoNonSiEliminaEUnRuoloInesistenteDaAssegnareE404() throws Exception {
        String u = utente(acme, "u1", "viewer");
        salva(acme, "posa", "cantieri-elenco:view");
        assegna(acme, "posa", u, 204);
        mvc.perform(delete("/api/platform/tenants/{id}/roles/posa", acme).with(admin()))
                .andExpect(status().isConflict());
        togli(acme, "posa", u, 204);
        mvc.perform(delete("/api/platform/tenants/{id}/roles/posa", acme).with(admin()))
                .andExpect(status().isNoContent());
        assegna(acme, "fantasma", u, 404);
        mvc.perform(put("/api/platform/tenants/{id}/roles/operaio/users/{u}", acme, "non valido!").with(admin()))
                .andExpect(status().isBadRequest());
    }

    // ------------------------------------------------------------ ultimo titolare e rimedio di emergenza

    @Test
    void lUltimoTitolareNonSiTogliMaConDueSi() throws Exception {
        String a = utente(acme, "a", "admin");
        String b = utente(acme, "b", "admin");
        titolare(acme, a);
        togli(acme, "admin", a, 409);
        assertThat(conta("select count(*) from user_roles ur join tenant_roles r on r.id = ur.role_id "
                + "where ur.tenant_id = ? and r.kind = 'system'", acme)).isEqualTo(1);
        // La console non è titolare ma, a differenza dell'azienda, può assegnare il ruolo di sistema.
        assegna(acme, "admin", b, 204);
        togli(acme, "admin", a, 204);
        togli(acme, "admin", b, 409);
        // Togliere a chi non lo ha è un no-op anche con un solo titolare.
        togli(acme, "admin", a, 204);
    }

    @Test
    void ilRimedioDiEmergenzaAssegnaIlRuoloDiSistemaConConfermaEAuditProprio() throws Exception {
        String u = utente(acme, "u1", "viewer");
        assertThat(effettivi.permessi(acme, u)).isEmpty();

        // Senza conferma esplicita non fa nulla.
        mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).with(admin())
                .contentType(JSON).content("{}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).with(admin())
                .contentType(JSON).content("{\"confirm\":false}")).andExpect(status().isBadRequest());
        assertThat(conta("select count(*) from user_roles where tenant_id = ?", acme)).isZero();

        mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).with(admin())
                .contentType(JSON).content("{\"confirm\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.assigned").value(true));
        // La cache dell'utente è già aggiornata: ora ha tutto il catalogo.
        assertThat(effettivi.permessi(acme, u)).contains("roles:manage", "users:manage");
        mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).with(admin())
                .contentType(JSON).content("{\"confirm\":true}"))
                .andExpect(jsonPath("$.assigned").value(false));

        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and source = 'platform_admin' "
                + "and actor = 'adm-1' and action = 'role.assign' and role_code = 'admin' "
                + "and details @> '{\"emergency\": true}'", acme)).isEqualTo(1);
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'role.emergency-owner'",
                acme)).isEqualTo(1);
        // Il rimedio non è un'assegnazione «normale» anche nel registro di piattaforma: una sola voce.
        assertThat(conta("select count(*) from platform_audit where tenant_id = ? and action = 'role.assign'", acme))
                .isZero();
    }

    @Test
    void ilRimedioNonSiApplicaAUnUtenteCheNonEsisteONonEDellAzienda() throws Exception {
        String uBeta = utente(beta, "b1", "viewer");
        for (String u : List.of("fantasma", uBeta)) {
            mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", acme, u).with(admin())
                    .contentType(JSON).content("{\"confirm\":true}")).andExpect(status().isNotFound());
        }
        mvc.perform(post("/api/platform/tenants/{id}/users/{u}/emergency-owner", UUID.randomUUID(), uBeta)
                .with(admin()).contentType(JSON).content("{\"confirm\":true}")).andExpect(status().isNotFound());
        assertThat(conta("select count(*) from user_roles where tenant_id in (?, ?)", acme, beta)).isZero();
    }

    // ------------------------------------------------------------ utenti della console

    @Test
    void iRuoliPersonalizzatiDellUtenteVannoAlDatabaseEIlProviderConservaICompositi() throws Exception {
        salva(acme, "posa", "cantieri-elenco:view");
        salva(acme, "gru", "maestranze-ore:view");
        // Come dopo il backfill: l'utente ha già un composito nel provider (e nel database).
        identity.roles.put(slugAcme + ".legacy", Set.of("cantieri-elenco:view"));
        String u = utente(acme, "u1", "operator", slugAcme + ".legacy");

        mvc.perform(put("/api/platform/tenants/{id}/users/{u}", acme, u).with(admin()).contentType(JSON)
                        .content("{\"roles\":[\"viewer\",\"" + slugAcme + ".posa\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles[0]").value("viewer"))
                .andExpect(jsonPath("$.roles[1]").value(slugAcme + ".posa"))
                .andExpect(jsonPath("$.roles.length()").value(2));
        // Provider: ruolo base nuovo e composito preesistente intatto (nessun accesso tolto in ibrido).
        var nelProvider = identity.listUsers(acme, slugAcme).get(0).roles();
        assertThat(nelProvider).containsExactlyInAnyOrder("viewer", slugAcme + ".legacy");
        // Database: il ruolo scelto, e l'elenco degli utenti lo mostra.
        assertThat(conta("select count(*) from user_roles ur join tenant_roles r on r.id = ur.role_id "
                + "where ur.tenant_id = ? and ur.user_id = ? and r.code = 'posa'", acme, u)).isEqualTo(1);
        mvc.perform(get("/api/platform/tenants/{id}/users", acme).with(admin()))
                .andExpect(jsonPath("$[0].roles[1]").value(slugAcme + ".posa"));

        // Cambiare ruolo personalizzato: posa esce, gru entra; ripetere non scrive altro.
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/platform/tenants/{id}/users/{u}", acme, u).with(admin()).contentType(JSON)
                    .content("{\"roles\":[\"viewer\",\"" + slugAcme + ".gru\"]}")).andExpect(status().isOk());
        }
        assertThat(effettivi.permessi(acme, u)).containsExactly("maestranze-ore:view");
        assertThat(conta("select count(*) from audit_ruoli where tenant_id = ? and action = 'role.unassign' "
                + "and role_code = 'posa'", acme)).isEqualTo(1);

        // Un ruolo che non esiste o è di un'altra azienda: 400, e nulla cambia.
        for (String rotto : List.of(slugAcme + ".fantasma", "t-" + beta + ".gru")) {
            mvc.perform(put("/api/platform/tenants/{id}/users/{u}", acme, u).with(admin()).contentType(JSON)
                    .content("{\"roles\":[\"viewer\",\"" + rotto + "\"]}")).andExpect(status().isBadRequest());
        }
        assertThat(effettivi.permessi(acme, u)).containsExactly("maestranze-ore:view");
    }

    @Test
    void creandoUnUtenteIRuoliPersonalizzatiVannoAlDatabase() throws Exception {
        salva(acme, "posa", "cantieri-elenco:view");
        mvc.perform(post("/api/platform/tenants/{id}/users", acme).with(admin()).contentType(JSON)
                        .content("{\"username\":\"mario.rossi\",\"email\":\"mario@rossi.example\",\"firstName\":\"Mario\","
                                + "\"lastName\":\"Rossi\",\"roles\":[\"viewer\",\"" + slugAcme + ".posa\"]}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.user.roles.length()").value(2));
        assertThat(conta("select count(*) from user_roles ur join tenant_roles r on r.id = ur.role_id "
                + "where ur.tenant_id = ? and r.code = 'posa'", acme)).isEqualTo(1);
        // Un ruolo inesistente non lascia un utente a metà.
        mvc.perform(post("/api/platform/tenants/{id}/users", acme).with(admin()).contentType(JSON)
                        .content("{\"username\":\"anna.verdi\",\"email\":\"anna@verdi.example\",\"firstName\":\"Anna\","
                                + "\"lastName\":\"Verdi\",\"roles\":[\"viewer\",\"" + slugAcme + ".fantasma\"]}"))
                .andExpect(status().isBadRequest());
        assertThat(identity.listUsers(acme, slugAcme)).hasSize(1);
    }

    // ------------------------------------------------------------ backfill

    @Test
    void ilBackfillNonAnnullaLeModificheDellaConsole() throws Exception {
        identity.saveRole(slugAcme, slugAcme + ".posa", Set.of("cantieri-elenco:view", "maestranze-ore:view"));
        utente(acme, "u1", "viewer", slugAcme + ".posa");
        mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", acme).param("apply", "true").with(admin()))
                .andExpect(status().isOk());
        // Dopo il primo backfill la console restringe «posa»: il backfill successivo non la riallinea al provider.
        salva(acme, "posa", "cantieri-elenco:view");
        mvc.perform(post("/api/platform/tenants/{id}/roles/backfill", acme).param("apply", "true").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.limitatoAiNuovi").value(true))
                .andExpect(jsonPath("$.ruoliAggiornati").value(0));
        assertThat(conta("select count(*) from tenant_role_permissions p join tenant_roles r on r.id = p.role_id "
                + "where r.tenant_id = ? and r.code = 'posa'", acme)).isEqualTo(1);
    }
}
