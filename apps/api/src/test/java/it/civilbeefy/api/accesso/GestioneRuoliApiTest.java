package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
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
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ruoli e assegnazioni gestiti dall'azienda (ADR 0035, voce 2.5): permesso richiesto, isolamento tra aziende,
 * nessuna escalation, ultimo titolare del ruolo di sistema, piano, audit senza dati personali, idempotenza.
 */
@AutoConfigureMockMvc
@Import(GestioneRuoliApiTest.UtentiFintiConfig.class)
class GestioneRuoliApiTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    RuoliAziendaService provisioning;
    @Autowired
    GestioneRuoliService gestione;
    @Autowired
    PermessiEffettiviService permessiEffettivi;

    UUID acme;
    UUID beta;

    @BeforeEach
    void setUp() {
        acme = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        beta = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : List.of(acme, beta)) {
            ContestoTenant.runAs(t, () -> provisioning.assicuraRuoli(t));
            // Il titolare del ruolo di sistema è nel database, come dopo il backfill.
            sql(t, "INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT ?, 'ada', id FROM tenant_roles "
                    + "WHERE tenant_id = ? AND kind = 'system'", t, t);
        }
    }

    // L'identità vera di Ada è «admin» nel token (tutti i permessi); gli altri usano permessi espliciti.
    JwtRequestPostProcessor ada(UUID tenant) {
        return JwtDiTest.person(tenant, "ada", "Ada Lovelace", "ada@example.com", "admin");
    }

    JwtRequestPostProcessor conPermessi(UUID tenant, String sub, String... codici) {
        return JwtDiTest.person(tenant, sub, "Utente Prova", "prova@example.com", codici);
    }

    void sql(UUID tenant, String istruzione, Object... args) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(istruzione, args));
    }

    int conta(UUID tenant, String da) {
        return ContestoTenant.callAs(tenant, () -> jdbc.queryForObject("SELECT count(*) FROM " + da, Integer.class));
    }

    static final MediaType JSON = MediaType.APPLICATION_JSON;

    String creaBody(String code, String... permessi) {
        return "{\"code\":\"" + code + "\",\"label\":\"Ruolo " + code + "\",\"permissions\":[\""
                + String.join("\",\"", permessi) + "\"]}";
    }

    // ------------------------------------------------------------ gerarchia

    @Test
    void laGerarchiaPredefinitaEQuellaConcordata() throws Exception {
        // Il ruolo di sistema sta fuori dalla gerarchia: nessun livello.
        mvc.perform(get("/api/roles").with(ada(acme))).andDo(r -> {
            var radice = new com.fasterxml.jackson.databind.ObjectMapper().readTree(r.getResponse().getContentAsString());
            for (var n : radice) {
                if ("admin".equals(n.get("code").asText())) {
                    assertThat(n.get("hierarchyLevel").isNull()).isTrue();
                }
            }
        });
        mvc.perform(get("/api/roles").with(ada(acme)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='proprieta')].hierarchyLevel").value(0))
                .andExpect(jsonPath("$[?(@.code=='amministrativo')].hierarchyLevel").value(1))
                .andExpect(jsonPath("$[?(@.code=='manager')].hierarchyLevel").value(2))
                .andExpect(jsonPath("$[?(@.code=='capocantiere')].hierarchyLevel").value(3))
                .andExpect(jsonPath("$[?(@.code=='caposquadra')].hierarchyLevel").value(4))
                .andExpect(jsonPath("$[?(@.code=='operaio')].hierarchyLevel").value(5))
                .andExpect(jsonPath("$[?(@.code=='subappaltatore')].hierarchyLevel").value(5))
                .andExpect(jsonPath("$[?(@.code=='admin')].label").value("Amministratore di Sistema"))
                .andExpect(jsonPath("$[?(@.code=='responsabile')]").isEmpty());
    }

    @Test
    void laGerarchiaSiSalvaEUnRuoloNuovoNasceAlLivelloBase() throws Exception {
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content("{\"code\":\"posatore\",\"label\":\"Posatore\",\"permissions\":[]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.hierarchyLevel").value(5));
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON)
                        .content("{\"code\":\"alto\",\"label\":\"Alto\",\"permissions\":[],\"hierarchyLevel\":1}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.hierarchyLevel").value(1));
        List<String> codici = new java.util.ArrayList<>();
        mvc.perform(get("/api/roles").with(ada(acme))).andDo(r -> {
            var radice = new com.fasterxml.jackson.databind.ObjectMapper().readTree(r.getResponse().getContentAsString());
            radice.forEach(n -> codici.add(n.get("code").asText()));
        });
        // Operaio e Subappaltatore restano insieme; tutti gli altri su un livello proprio, dall'alto al basso.
        List<List<String>> livelli = new java.util.ArrayList<>();
        List<String> alto = List.of("proprieta", "amministrativo", "manager", "capocantiere", "caposquadra");
        alto.forEach(c -> livelli.add(List.of(c)));
        List<String> resto = new java.util.ArrayList<>(codici);
        resto.removeAll(alto);
        resto.remove("admin");
        livelli.add(resto);
        String corpo = "{\"levels\":[" + livelli.stream().map(l -> "[\"" + String.join("\",\"", l) + "\"]")
                .collect(java.util.stream.Collectors.joining(",")) + "]}";
        mvc.perform(put("/api/roles/hierarchy").with(ada(acme)).contentType(JSON).content(corpo))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='posatore')].hierarchyLevel").value(5));
        // Un'altra azienda non vede la gerarchia scelta da questa.
        mvc.perform(get("/api/roles").with(ada(beta)))
                .andExpect(jsonPath("$[?(@.code=='posatore')]").isEmpty());
    }

    @Test
    void laGerarchiaRifiutaRuoliMancantiDuplicatiOSconosciuti() throws Exception {
        mvc.perform(put("/api/roles/hierarchy").with(ada(acme)).contentType(JSON)
                        .content("{\"levels\":[[\"proprieta\"]]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/roles/hierarchy").with(ada(acme)).contentType(JSON)
                        .content("{\"levels\":[[\"proprieta\",\"proprieta\"],[\"inesistente\"]]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/roles/hierarchy").with(ada(acme)).contentType(JSON)
                        .content("{\"levels\":[[\"proprieta\"],[]]}"))
                .andExpect(status().isBadRequest());
        // Il ruolo di sistema non entra nella gerarchia, nemmeno se lo si indica.
        mvc.perform(put("/api/roles/hierarchy").with(ada(acme)).contentType(JSON)
                        .content("{\"levels\":[[\"admin\"]]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/roles/hierarchy").with(JwtDiTest.user(acme, "operator")).contentType(JSON)
                        .content("{\"levels\":[[\"proprieta\"]]}"))
                .andExpect(status().isForbidden());
    }

    // ------------------------------------------------------------ accesso

    @Test
    void senzaRolesManageTuttiGliEndpointRispondono403() throws Exception {
        JwtRequestPostProcessor operatore = JwtDiTest.user(acme, "operator");
        mvc.perform(get("/api/roles").with(operatore)).andExpect(status().isForbidden());
        mvc.perform(get("/api/roles/permissions").with(operatore)).andExpect(status().isForbidden());
        mvc.perform(get("/api/roles/assignments").with(operatore)).andExpect(status().isForbidden());
        mvc.perform(post("/api/roles").with(operatore).contentType(JSON).content(creaBody("nuovo", "cantieri-elenco:view")))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/roles/operaio").with(operatore).contentType(JSON)
                .content("{\"label\":\"X\",\"permissions\":[]}")).andExpect(status().isForbidden());
        mvc.perform(delete("/api/roles/operaio").with(operatore)).andExpect(status().isForbidden());
        mvc.perform(put("/api/roles/operaio/users/u1").with(operatore)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/roles/operaio/users/u1").with(operatore)).andExpect(status().isForbidden());
        // users:manage non basta: è un permesso distinto.
        mvc.perform(get("/api/roles").with(conPermessi(acme, "capo", "users:manage"))).andExpect(status().isForbidden());
        // Il Manager del modello (versione 2) non ha roles:manage.
        mvc.perform(get("/api/roles").with(conPermessi(acme, "manager", "home-numeri:view", "cantieri-elenco:view")))
                .andExpect(status().isForbidden());
    }

    @Test
    void elencoConRuoloDiSistemaCalcolatoEIsolamentoTraAziende() throws Exception {
        mvc.perform(post("/api/roles").with(ada(beta)).contentType(JSON).content(creaBody("solo-beta", "cantieri-elenco:view")))
                .andExpect(status().isCreated());
        String corpo = mvc.perform(get("/api/roles").with(ada(acme))).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='admin')].kind").value("system"))
                .andExpect(jsonPath("$[?(@.code=='solo-beta')]").isEmpty())
                .andExpect(jsonPath("$[?(@.code=='admin')].userCount").value(1))
                .andReturn().getResponse().getContentAsString();
        // Il ruolo di sistema porta l'intero catalogo, calcolato (non righe del database).
        var admin = new com.fasterxml.jackson.databind.ObjectMapper().readTree(corpo).findParents("code").stream()
                .filter(n -> "admin".equals(n.get("code").asText())).findFirst().orElseThrow();
        assertThat(admin.get("permissions").size())
                .isEqualTo(new CatalogoPermessi(List.of(new PermessiNucleo(), new PermessiMenu(),
            new it.civilbeefy.api.contabilita.PermessiContabilita(),
            new it.civilbeefy.api.attrezzature.PermessiAttrezzature(),
            new it.civilbeefy.api.fornitori.PermessiFornitori())).tutti().size());
        // Né un'azienda può toccare i ruoli di un'altra: il codice non esiste nella sua.
        mvc.perform(put("/api/roles/solo-beta").with(ada(acme)).contentType(JSON)
                .content("{\"label\":\"X\",\"permissions\":[]}")).andExpect(status().isNotFound());
        mvc.perform(put("/api/roles/solo-beta/users/ada").with(ada(acme))).andExpect(status().isNotFound());
        assertThat(conta(beta, "tenant_roles")).isEqualTo(2 + ModelliRuolo.STANDARD.size());
    }

    // ------------------------------------------------------------ definizione dei ruoli

    @Test
    void creaUnRuoloEScriveLAuditConOrigineFissaESenzaDatiPersonali() throws Exception {
        // La richiesta prova a imporre origine e attore: vengono ignorati.
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(
                "{\"code\":\"posa\",\"label\":\"Posa\",\"permissions\":[\"attachments:write\"],"
                        + "\"source\":\"platform_admin\",\"actor\":\"altri\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.kind").value("custom"))
                // attachments:write implica attachments:read: l'editor li salva entrambi.
                .andExpect(jsonPath("$.permissions.length()").value(2));
        var riga = ContestoTenant.callAs(acme, () -> jdbc.queryForMap(
                "SELECT actor, source, action, role_code, details::text AS dettagli FROM audit_ruoli "
                        + "WHERE action = 'role.create'"));
        assertThat(riga.get("actor")).isEqualTo("ada");
        assertThat(riga.get("source")).isEqualTo("tenant_admin");
        assertThat(riga.get("role_code")).isEqualTo("posa");
        assertThat((String) riga.get("dettagli")).doesNotContain("Ada", "Lovelace", "example.com", "Posa");
    }

    @Test
    void creazioneRifiutata_duplicato_codiceNonValido_permessoSconosciuto() throws Exception {
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("operaio", "cantieri-elenco:view")))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("Maiuscole", "cantieri-elenco:view")))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("nuovo", "inventato:tutto")))
                .andExpect(status().isBadRequest());
        assertThat(conta(acme, "audit_ruoli")).isEqualTo(1); // solo il bootstrap
    }

    @Test
    void nonSiConcedeUnPermessoCheNonSiHa() throws Exception {
        // Un gestore dei ruoli senza users:manage non può creare né ampliare ruoli con users:manage.
        JwtRequestPostProcessor gestore = conPermessi(acme, "gestore", "roles:manage", "cantieri-elenco:view");
        mvc.perform(post("/api/roles").with(gestore).contentType(JSON).content(creaBody("capi", "users:manage")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/roles").with(gestore).contentType(JSON).content(creaBody("vista", "cantieri-elenco:view")))
                .andExpect(status().isCreated());
        mvc.perform(put("/api/roles/vista").with(gestore).contentType(JSON)
                .content("{\"label\":\"Vista\",\"permissions\":[\"cantieri-elenco:view\",\"users:manage\"]}"))
                .andExpect(status().isForbidden());
        // Ruolo standard che ha già permessi che il gestore non ha: non può assegnarlo.
        mvc.perform(put("/api/roles/caposquadra/users/u1").with(gestore)).andExpect(status().isForbidden());
        // L'elenco dei permessi mostra cosa può concedere.
        mvc.perform(get("/api/roles/permissions").with(gestore)).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='cantieri-elenco:view')].grantable").value(true))
                .andExpect(jsonPath("$[?(@.code=='users:manage')].grantable").value(false));
        assertThat(conta(acme, "user_roles")).isEqualTo(1);
    }

    @Test
    void unPermessoEscluso_DalPianoNonSiConcede() throws Exception {
        // «base» senza aiAssistant: assistant:use non avrebbe effetto.
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("chat", "assistant:use")))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/roles/permissions").with(ada(acme)))
                .andExpect(jsonPath("$[?(@.code=='assistant:use')].grantable").value(false))
                .andExpect(jsonPath("$[?(@.code=='assistant:use')].reason").value("escluso dal piano"));
        UUID conIa = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        ContestoTenant.runAs(conIa, () -> provisioning.assicuraRuoli(conIa));
        mvc.perform(post("/api/roles").with(JwtDiTest.user(conIa, "admin")).contentType(JSON)
                .content(creaBody("chat", "assistant:use"))).andExpect(status().isCreated());
    }

    @Test
    void personalizzareUnRuoloStandardLoMarcaEdESIdempotente() throws Exception {
        String corpo = "{\"label\":\"Operaio\",\"permissions\":[\"maestranze-ore:view\"]}";
        mvc.perform(put("/api/roles/operaio").with(ada(acme)).contentType(JSON).content(corpo))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.customized").value(true))
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.templateVersion").value(ModelliRuolo.trova("operaio").orElseThrow().versione()))
                .andExpect(jsonPath("$.permissions.length()").value(1));
        // Stessa richiesta: nessun cambiamento, né versione né audit.
        mvc.perform(put("/api/roles/operaio").with(ada(acme)).contentType(JSON).content(corpo))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        assertThat(conta(acme, "audit_ruoli WHERE action = 'role.update'")).isEqualTo(1);
        // Versione obsoleta → 409.
        mvc.perform(put("/api/roles/operaio").with(ada(acme)).contentType(JSON)
                .content("{\"label\":\"Operaio\",\"permissions\":[\"cantieri-elenco:view\"],\"version\":0}"))
                .andExpect(status().isConflict());
    }

    @Test
    void ilRuoloDiSistemaNonSiModificaNeSiElimina() throws Exception {
        mvc.perform(put("/api/roles/admin").with(ada(acme)).contentType(JSON)
                .content("{\"label\":\"X\",\"permissions\":[]}")).andExpect(status().isConflict());
        mvc.perform(delete("/api/roles/admin").with(ada(acme))).andExpect(status().isConflict());
        mvc.perform(delete("/api/roles/operaio").with(ada(acme))).andExpect(status().isConflict());
    }

    @Test
    void eliminareUnRuoloEIdempotenteEUnRuoloAssegnatoNonSiElimina() throws Exception {
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("temp", "cantieri-elenco:view")))
                .andExpect(status().isCreated());
        mvc.perform(put("/api/roles/temp/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/temp").with(ada(acme))).andExpect(status().isConflict());
        mvc.perform(delete("/api/roles/temp/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/temp").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/temp").with(ada(acme))).andExpect(status().isNoContent());
        assertThat(conta(acme, "audit_ruoli WHERE action = 'role.delete'")).isEqualTo(1);
    }

    // ------------------------------------------------------------ assegnazioni

    @Test
    void assegnareEIdempotenteEAggiornaSubitoLaCache() throws Exception {
        assertThat(permessiEffettivi.permessi(acme, "u1")).isEmpty(); // riempie la cache
        mvc.perform(put("/api/roles/operaio/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(put("/api/roles/operaio/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        assertThat(permessiEffettivi.permessi(acme, "u1"))
                .isEqualTo(ModelliRuolo.trova("operaio").orElseThrow().permessi());
        assertThat(conta(acme, "audit_ruoli WHERE action = 'role.assign'")).isEqualTo(1);
        assertThat(conta(acme, "audit_utenti WHERE action = 'user.role'")).isEqualTo(1);
        var riga = ContestoTenant.callAs(acme, () -> jdbc.queryForMap(
                "SELECT actor, source, target_user FROM audit_ruoli WHERE action = 'role.assign'"));
        assertThat(riga).containsEntry("actor", "ada").containsEntry("source", "tenant_admin")
                .containsEntry("target_user", "u1");
        mvc.perform(delete("/api/roles/operaio/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/operaio/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        assertThat(permessiEffettivi.permessi(acme, "u1")).isEmpty();
        assertThat(conta(acme, "audit_ruoli WHERE action = 'role.unassign'")).isEqualTo(1);
        mvc.perform(get("/api/roles/assignments").with(ada(acme))).andExpect(jsonPath("$[0].userId").value("ada"));
    }

    @Test
    void modificareUnRuoloAssegnatoEspelleLaCacheDellAzienda() throws Exception {
        mvc.perform(put("/api/roles/operaio/users/u1").with(ada(acme))).andExpect(status().isNoContent());
        assertThat(permessiEffettivi.permessi(acme, "u1")).contains("maestranze-ore:edit");
        mvc.perform(put("/api/roles/operaio").with(ada(acme)).contentType(JSON)
                .content("{\"label\":\"Operaio\",\"permissions\":[\"cantieri-elenco:view\"]}")).andExpect(status().isOk());
        assertThat(permessiEffettivi.permessi(acme, "u1")).containsExactly("cantieri-elenco:view");
    }

    @Test
    void nonSiAssegnaUnRuoloAUnUtenteCheNonEsiste() throws Exception {
        mvc.perform(put("/api/roles/admin/users/fantasma").with(ada(acme))).andExpect(status().isNotFound());
        mvc.perform(put("/api/roles/operaio/users/fantasma").with(ada(acme))).andExpect(status().isNotFound());
        assertThat(conta(acme, "user_roles")).isEqualTo(1);
    }

    @Test
    void icodiciDelRuoloDiSistemaEDeiModelliSonoRiservati() throws Exception {
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("manager", "cantieri-elenco:view")))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/roles").with(ada(acme)).contentType(JSON).content(creaBody("admin", "cantieri-elenco:view")))
                .andExpect(status().isConflict());
    }

    @Test
    void identificativoUtenteNonValidoERifiutato() throws Exception {
        mvc.perform(put("/api/roles/operaio/users/a b").with(ada(acme))).andExpect(status().isBadRequest());
    }

    // ------------------------------------------------------------ ruolo di sistema

    @Test
    void ilRuoloDiSistemaLoAssegnaESoloChiNeETitolare() throws Exception {
        // Ha roles:manage ma non è titolare: né assegna né toglie il ruolo di sistema.
        JwtRequestPostProcessor gestore = conPermessi(acme, "gestore", "roles:manage");
        mvc.perform(put("/api/roles/admin/users/gestore").with(gestore)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/roles/admin/users/ada").with(gestore)).andExpect(status().isForbidden());
        mvc.perform(put("/api/roles/admin/users/bruno").with(ada(acme))).andExpect(status().isNoContent());
        // Bruno, ora titolare, può a sua volta assegnarlo (ha tutto il catalogo).
        mvc.perform(put("/api/roles/admin/users/carla").with(conPermessi(acme, "bruno", "roles:manage")))
                .andExpect(status().isNoContent());
        assertThat(conta(acme, "user_roles ur JOIN tenant_roles r ON r.id = ur.role_id WHERE r.kind = 'system'"))
                .isEqualTo(3);
    }

    @Test
    void l_ultimoTitolareDelRuoloDiSistemaNonSiTogliere() throws Exception {
        mvc.perform(delete("/api/roles/admin/users/ada").with(ada(acme))).andExpect(status().isConflict());
        mvc.perform(put("/api/roles/admin/users/bruno").with(ada(acme))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/admin/users/ada").with(ada(acme))).andExpect(status().isNoContent());
        // Ripetere è innocuo; ma Bruno ora è l'ultimo.
        mvc.perform(delete("/api/roles/admin/users/ada").with(conPermessi(acme, "bruno", "roles:manage")))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/roles/admin/users/bruno").with(conPermessi(acme, "bruno", "roles:manage")))
                .andExpect(status().isConflict());
    }

    @Test
    void dueTitolariCheSiTolgonoAVicendaNonLasciano_L_AziendaSenzaNessuno() throws Exception {
        mvc.perform(put("/api/roles/admin/users/bruno").with(ada(acme))).andExpect(status().isNoContent());
        var a = new GestioneRuoliService.Attore("ada", List.of("roles:manage"));
        var b = new GestioneRuoliService.Attore("bruno", List.of("roles:manage"));
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch via = new CountDownLatch(1);
        try {
            Future<Boolean> primo = pool.submit(() -> tentaTogliere(via, "bruno", a));
            Future<Boolean> secondo = pool.submit(() -> tentaTogliere(via, "ada", b));
            via.countDown();
            // Con il blocco di riga sull'azienda le due scritture si serializzano: la seconda vede già la prima.
            assertThat(List.of(primo.get(), secondo.get())).containsExactlyInAnyOrder(true, false);
        } finally {
            pool.shutdownNow();
        }
        assertThat(conta(acme, "user_roles ur JOIN tenant_roles r ON r.id = ur.role_id WHERE r.kind = 'system'"))
                .isEqualTo(1);
    }

    private boolean tentaTogliere(CountDownLatch via, String utente, GestioneRuoliService.Attore attore)
            throws InterruptedException {
        via.await();
        try {
            ContestoTenant.runAs(acme, () -> gestione.togli("admin", utente, attore));
            return true;
        } catch (ResponseStatusException e) {
            // Chi perde la gara o non è più titolare (403, già tolto dal vincitore) o sarebbe l'ultimo (409).
            assertThat(e.getStatusCode().value()).isIn(403, 409);
            return false;
        }
    }

    /** Utenti dell'identità finta: esistono tutti tranne «fantasma». */
    @TestConfiguration
    static class UtentiFintiConfig {
        @Bean
        @Primary
        VerificaUtentiAzienda utentiFinti() {
            return (tenant, utente) -> !"fantasma".equals(utente);
        }
    }
}
