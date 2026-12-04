package it.civilbeefy.api.accesso;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sorgente {@code db} (ADR 0035, voce 2.9): le autorità vengono dal database e il claim dei ruoli non
 * conta. I token passano dal convertitore vero dell'applicazione, non da {@code JwtDiTest}.
 */
@AutoConfigureMockMvc
@TestPropertySource(properties = "civil-beefy.security.sorgente-permessi=db")
class SorgentePermessiDbTest extends TestIntegrazioneBase {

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
    RuoliAziendaService ruoli;
    @Autowired
    RuoloAutoritaConverter converter;
    @Autowired
    CatalogoPermessi catalogo;
    @MockitoSpyBean
    PermessiEffettiviService permessiEffettivi;

    UUID tenantA;
    UUID tenantB;

    @BeforeEach
    void setUp() {
        DatiDiTest.registraEntitaDiProva();
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        ContestoTenant.runAs(tenantB, () -> ruoli.assicuraRuoli(tenantB));
    }

    private void assegna(UUID tenant, String utente, String codiceRuolo) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                utente, tenant, codiceRuolo));
    }

    /** Token con i ruoli indicati nel claim, convertito dal convertitore dell'applicazione (sorgente db). */
    private JwtRequestPostProcessor token(UUID tenant, String utente, String... claimRuoli) {
        return jwt().jwt(j -> j.subject(utente).claim("preferred_username", utente)
                .claim("tenant_id", tenant.toString()).claim("roles", List.of(claimRuoli))).authorities(converter);
    }

    private org.springframework.test.web.servlet.ResultActions leggiAllegati(JwtRequestPostProcessor t)
            throws Exception {
        return mvc.perform(get("/api/attachments").param("entityType", "prova")
                .param("entityId", UUID.randomUUID().toString()).with(t));
    }

    @Test
    void iPermessiVengonoDalDatabase() throws Exception {
        assegna(tenantA, "u-op", "operator");
        leggiAllegati(token(tenantA, "u-op", "viewer")).andExpect(status().isOk());
    }

    @Test
    void ilClaimDeiRuoliNonConcedePiuNulla() throws Exception {
        assegna(tenantA, "u-operaio", "operaio");
        // Il token dice admin, il database operaio (senza attachments:read): vale il database.
        leggiAllegati(token(tenantA, "u-operaio", "admin")).andExpect(status().isForbidden());
    }

    @Test
    void unUtenteSenzaAssegnazioniNonHaPermessi() throws Exception {
        leggiAllegati(token(tenantA, "u-nessuno", "admin")).andExpect(status().isForbidden());
        mvc.perform(get("/api/me").with(token(tenantA, "u-nessuno", "admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles.length()").value(0))
                .andExpect(jsonPath("$.permissions.length()").value(0));
    }

    // Nota: con MockMvc il token è convertito prima dei filtri, quindi qui si vede il 403 di «nessuna autorità»;
    // il 503 del filtro è coperto da PermessiNonDisponibiliFilterTest.
    @Test
    void laLetturaFallitaNonDaPermessiNeUsaValoriVecchi() throws Exception {
        assegna(tenantA, "u-guasto", "operator");
        leggiAllegati(token(tenantA, "u-guasto")).andExpect(status().isOk());

        permessiEffettivi.espelliUtente(tenantA, "u-guasto");
        doThrow(new IllegalStateException("database non raggiungibile")).when(permessiEffettivi)
                .profilo(any(), any());
        leggiAllegati(token(tenantA, "u-guasto", "admin")).andExpect(status().isForbidden());
        mvc.perform(get("/api/me").with(token(tenantA, "u-guasto"))).andExpect(status().isServiceUnavailable());
    }

    @Test
    void ilRuoloDiSistemaDaTuttoIlCatalogoEIlRuoloBase() throws Exception {
        assegna(tenantA, "u-titolare", "admin");
        mvc.perform(get("/api/me").with(token(tenantA, "u-titolare")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles[0]").value("admin"))
                .andExpect(jsonPath("$.permissions.length()").value(catalogo.tutti().size()));
        leggiAllegati(token(tenantA, "u-titolare")).andExpect(status().isOk());
    }

    @Test
    void ilPianoDellAziendaPrevaleSuiPermessi() throws Exception {
        // Titolare con tutti i permessi, ma il piano non include l'assistente.
        assegna(tenantA, "u-piano", "admin");
        mvc.perform(post("/api/ai/chat").with(token(tenantA, "u-piano"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messages\":[{\"role\":\"USER\",\"content\":\"ciao\"}]}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void unAziendaNonVedeIRuoliDiUnAltra() throws Exception {
        assegna(tenantA, "u-doppio", "operator");
        leggiAllegati(token(tenantA, "u-doppio")).andExpect(status().isOk());
        leggiAllegati(token(tenantB, "u-doppio", "admin")).andExpect(status().isForbidden());
    }

    @Test
    void ilProfiloElencaRuoliEPermessiEffettivi() throws Exception {
        assegna(tenantA, "u-profilo", "caposquadra");
        mvc.perform(get("/api/me").with(token(tenantA, "u-profilo", "admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles[0]").value("caposquadra"))
                .andExpect(jsonPath("$.permissions").value(org.hamcrest.Matchers.containsInAnyOrder(
                        ModelliRuolo.trova("caposquadra").orElseThrow().permessi().toArray(String[]::new))));
    }
}
