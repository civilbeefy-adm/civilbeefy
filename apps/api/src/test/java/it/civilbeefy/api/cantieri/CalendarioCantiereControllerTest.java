package it.civilbeefy.api.cantieri;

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
import org.springframework.transaction.support.TransactionTemplate;

/** Calendario lavorativo del cantiere: predefinito, upsert idempotente, validazione, isolamento e permessi (voce 1.10c). */
@AutoConfigureMockMvc
class CalendarioCantiereControllerTest extends TestIntegrazioneBase {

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
    UUID cantiere;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, 'u-admin', id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'", t));
        }
        cantiere = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + cantiere).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-01","name":"Ponte","amount":1,"bidCost":1,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private static final String CALENDARIO = """
            {"workDays":[1,2,3,4,5,6],"nationalHolidays":false,
             "closures":[{"from":"2026-08-10","to":"2026-08-21","label":"Ferie"}]}
            """;

    @Test
    void defaultsThenUpsertIsIdempotent() throws Exception {
        mvc.perform(get("/api/site-calendars/" + cantiere).with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workDays.length()").value(5))
                .andExpect(jsonPath("$.nationalHolidays").value(true));
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/site-calendars/" + cantiere).with(admin(tenantA))
                    .contentType(MediaType.APPLICATION_JSON).content(CALENDARIO)).andExpect(status().isOk());
        }
        mvc.perform(get("/api/site-calendars/" + cantiere).with(admin(tenantA)))
                .andExpect(jsonPath("$.workDays.length()").value(6))
                .andExpect(jsonPath("$.nationalHolidays").value(false))
                .andExpect(jsonPath("$.closures[0].label").value("Ferie"))
                .andExpect(jsonPath("$.closures[0].from").value("2026-08-10"));
    }

    @Test
    void invalidCalendarsAreRejected() throws Exception {
        for (String corpo : new String[] {
                "{\"workDays\":[],\"nationalHolidays\":true,\"closures\":[]}",
                "{\"workDays\":[8],\"nationalHolidays\":true,\"closures\":[]}",
                "{\"workDays\":[1],\"nationalHolidays\":true,\"closures\":[{\"from\":\"2026-08-21\",\"to\":\"2026-08-10\",\"label\":\"x\"}]}",
                "{\"workDays\":[1],\"nationalHolidays\":true,\"closures\":[{\"from\":\"2026-13-40\",\"to\":\"2026-13-41\",\"label\":\"x\"}]}" }) {
            mvc.perform(put("/api/site-calendars/" + cantiere).with(admin(tenantA))
                    .contentType(MediaType.APPLICATION_JSON).content(corpo)).andExpect(status().isBadRequest());
        }
    }

    @Test
    void aTenantCannotReadOrWriteTheCalendarOfAnother() throws Exception {
        mvc.perform(get("/api/site-calendars/" + cantiere).with(admin(tenantB))).andExpect(status().isNotFound());
        mvc.perform(put("/api/site-calendars/" + cantiere).with(admin(tenantB))
                .contentType(MediaType.APPLICATION_JSON).content(CALENDARIO)).andExpect(status().isNotFound());
    }

    @Test
    void viewersReadButCannotWrite() throws Exception {
        JwtRequestPostProcessor lettore = JwtDiTest.person(tenantA, "u-lettore", "L", "l@example.com", "gantt-diagramma:view");
        // Chi ha solo il permesso di consultazione vede i cantieri a lui assegnati.
        UUID assegnato = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + assegnato).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-77","name":"Ponte","amount":1,"bidCost":1,"status":"running","progress":0,
                 "managerId":"u-lettore","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        mvc.perform(get("/api/site-calendars/" + assegnato).with(lettore)).andExpect(status().isOk());
        mvc.perform(put("/api/site-calendars/" + cantiere).with(lettore)
                .contentType(MediaType.APPLICATION_JSON).content(CALENDARIO)).andExpect(status().isForbidden());
    }
}
