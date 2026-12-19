package it.civilbeefy.api.attrezzature;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Come si segnano le ore dei mezzi sul cantiere (voce 1.16l): «ogni giorno» se mai scelto, upsert idempotente, con il
 * calendario lavorativo del cantiere; la cambia solo chi conferma le ore; isolamento tra aziende.
 */
@AutoConfigureMockMvc
class ImpostazioneOreControllerTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    RuoliAziendaService ruoli;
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
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cs" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-01","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Carlo Cantiere", "cc@example.com", "attrezzature-ore:view",
                "attrezzature-ore:edit", "equipment-hours:approve");
    }

    private ResultActions scegli(JwtRequestPostProcessor chi, String modo) throws Exception {
        return mvc.perform(put("/api/equipment-hours-settings/" + sito).with(chi)
                .contentType(MediaType.APPLICATION_JSON).content("{\"id\":\"%s\",\"mode\":\"%s\"}".formatted(sito, modo)));
    }

    @Test
    void dailyByDefaultThenTheSiteManagerChoosesWeekly() throws Exception {
        mvc.perform(get("/api/equipment-hours-settings/" + sito).with(capocantiere(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("daily"))
                .andExpect(jsonPath("$.workDays.length()").value(5))
                .andExpect(jsonPath("$.nationalHolidays").value(true));
        // Il calendario del cantiere arriva con l'impostazione: sabato lavorativo e una chiusura.
        mvc.perform(put("/api/site-calendars/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"workDays":[1,2,3,4,5,6],"nationalHolidays":false,
                         "closures":[{"from":"2026-08-10","to":"2026-08-21","label":"Ferie"}]}
                        """)).andExpect(status().isOk());
        for (int i = 0; i < 2; i++) {
            scegli(capocantiere(tenantA), "weekly").andExpect(status().isOk());
        }
        mvc.perform(get("/api/equipment-hours-settings/" + sito).with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.mode").value("weekly"))
                .andExpect(jsonPath("$.workDays.length()").value(6))
                .andExpect(jsonPath("$.nationalHolidays").value(false))
                .andExpect(jsonPath("$.closures[0].from").value("2026-08-10"))
                .andExpect(jsonPath("$.closures[0].to").value("2026-08-21"));
        scegli(capocantiere(tenantA), "monthly").andExpect(status().isOk()).andExpect(jsonPath("$.mode").value("monthly"));
    }

    @Test
    void anUnknownModeIsRejected() throws Exception {
        scegli(capocantiere(tenantA), "yearly").andExpect(status().isBadRequest());
    }

    @Test
    void theForemanReadsButCannotChangeIt() throws Exception {
        JwtRequestPostProcessor caposquadra = JwtDiTest.person(tenantA, "u-cs", "Ciro Squadra", "cs@example.com",
                "attrezzature-ore:view", "attrezzature-ore:edit");
        mvc.perform(get("/api/equipment-hours-settings/" + sito).with(caposquadra)).andExpect(status().isOk());
        scegli(caposquadra, "weekly").andExpect(status().isForbidden());
    }

    @Test
    void aTenantCannotReadOrChangeTheSettingOfAnother() throws Exception {
        mvc.perform(get("/api/equipment-hours-settings/" + sito).with(capocantiere(tenantB)))
                .andExpect(status().isNotFound());
        scegli(capocantiere(tenantB), "weekly").andExpect(status().isNotFound());
        mvc.perform(get("/api/equipment-hours-settings/" + sito).with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.mode").value("daily"));
    }
}
