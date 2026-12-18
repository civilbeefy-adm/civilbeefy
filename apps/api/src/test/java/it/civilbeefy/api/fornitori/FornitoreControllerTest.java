package it.civilbeefy.api.fornitori;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
 * Indagine di mercato (voce 1.18a): elenco unico con le aziende degli altri moduli, unicità per nome normalizzato e
 * partita IVA, permessi, isolamento tra aziende, cancellazione ripetibile.
 */
@AutoConfigureMockMvc
class FornitoreControllerTest extends TestIntegrazioneBase {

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

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
        }
        // Le stesse aziende scritte come testo negli altri moduli: un materiale e due operai in subappalto.
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("INSERT INTO materials (id, tenant_id, name, unit, supplier_name) VALUES (?, ?, ?, 'm', ?)",
                    UUID.randomUUID(), tenantA, "Tubo PVC 110", "Rossi S.r.l.");
            for (String nome : new String[] { "Mario", "Luca" }) {
                jdbc.update("""
                        INSERT INTO workers (id, tenant_id, kind, first_name, last_name, qualification, company_name)
                        VALUES (?, ?, 'subcontract', ?, 'Verdi', 'Carpentiere', 'Edil Bianchi snc')
                        """, UUID.randomUUID(), tenantA, nome);
            }
        });
    }

    private JwtRequestPostProcessor ufficio(UUID tenant) {
        return JwtDiTest.person(tenant, "u-uff", "Ufficio", "u@example.com", "fornitori-indagine:view",
                "fornitori-indagine:edit", "materiali-elenco:view", "maestranze-elenco:view");
    }

    private ResultActions scrivi(JwtRequestPostProcessor chi, UUID id, String corpo) throws Exception {
        return mvc.perform(put("/api/suppliers/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content(corpo));
    }

    @Test
    void theListJoinsWrittenCompaniesWithThoseFoundInOtherModules() throws Exception {
        UUID rossi = UUID.randomUUID();
        scrivi(ufficio(tenantA), rossi, """
                {"name":"ROSSI SRL","category":"materials","vatNumber":"IT 07643520567","keywords":"tubi raccordi",
                 "city":"Bari","rating":4}
                """).andExpect(status().isOk())
                .andExpect(jsonPath("$.vatNumber").value("07643520567"))
                .andExpect(jsonPath("$.vatValid").value(true));
        mvc.perform(get("/api/suppliers").with(ufficio(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("Edil Bianchi snc"))
                .andExpect(jsonPath("$[0].id").doesNotExist())
                .andExpect(jsonPath("$[0].toComplete").value(true))
                .andExpect(jsonPath("$[0].category").value("subcontract"))
                .andExpect(jsonPath("$[0].foundIn[0]").value("workers"))
                .andExpect(jsonPath("$[0].usedFor[0]").value("Carpentiere"))
                .andExpect(jsonPath("$[1].id").value(rossi.toString()))
                .andExpect(jsonPath("$[1].toComplete").value(false))
                .andExpect(jsonPath("$[1].foundIn[0]").value("materials"))
                .andExpect(jsonPath("$[1].usedFor[0]").value("Tubo PVC 110"))
                .andExpect(jsonPath("$[1].rating").value(4));
    }

    @Test
    void sameNameOrSameVatNumberIsRefusedWrongCheckDigitOnlyWarns() throws Exception {
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Rossi srl\",\"vatNumber\":\"07643520567\"}")
                .andExpect(status().isOk());
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Rossi S.p.A.\"}").andExpect(status().isConflict());
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Gialli\",\"vatNumber\":\"07643520567\"}")
                .andExpect(status().isConflict());
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Gialli\",\"vatNumber\":\"1234\"}")
                .andExpect(status().isBadRequest());
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Gialli\",\"vatNumber\":\"07643520568\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.vatValid").value(false));
    }

    @Test
    void onlyWhoCanEditWritesWithoutViewNothingIsVisible() throws Exception {
        JwtRequestPostProcessor lettore = JwtDiTest.person(tenantA, "u-cc", "Capo", "c@example.com",
                "fornitori-indagine:view");
        JwtRequestPostProcessor nessuno = JwtDiTest.person(tenantA, "u-op", "Operaio", "o@example.com",
                "rapportini-giorno:view");
        mvc.perform(get("/api/suppliers").with(lettore)).andExpect(status().isOk());
        scrivi(lettore, UUID.randomUUID(), "{\"name\":\"Gialli\"}").andExpect(status().isForbidden());
        mvc.perform(get("/api/suppliers").with(nessuno)).andExpect(status().isForbidden());
    }

    @Test
    void companiesFromOtherModulesOnlyForWhoSeesThoseModules() throws Exception {
        // Solo l'Indagine di mercato e l'elenco materiali: le ditte di Maestranze restano nascoste.
        JwtRequestPostProcessor soloMateriali = JwtDiTest.person(tenantA, "u-cc", "Capo", "c@example.com",
                "fornitori-indagine:view", "materiali-elenco:view");
        mvc.perform(get("/api/suppliers").with(soloMateriali))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].name").value("Rossi S.r.l."));
        JwtRequestPostProcessor soloIndagine = JwtDiTest.person(tenantA, "u-cc", "Capo", "c@example.com",
                "fornitori-indagine:view");
        mvc.perform(get("/api/suppliers").with(soloIndagine)).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void anotherCompanyDoesNotSeeTheList() throws Exception {
        scrivi(ufficio(tenantA), UUID.randomUUID(), "{\"name\":\"Gialli\"}").andExpect(status().isOk());
        mvc.perform(get("/api/suppliers").with(ufficio(tenantB)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void deleteIsRepeatableAndTheCompanyComesBackToComplete() throws Exception {
        UUID rossi = UUID.randomUUID();
        scrivi(ufficio(tenantA), rossi, "{\"name\":\"Rossi\"}").andExpect(status().isOk());
        mvc.perform(delete("/api/suppliers/" + rossi).with(ufficio(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/suppliers/" + rossi).with(ufficio(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/suppliers").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1].name").value("Rossi S.r.l."))
                .andExpect(jsonPath("$[1].toComplete").value(true));
        // Riscriverla dopo la cancellazione (stesso id, come fa la outbox) la rimette nell'elenco.
        scrivi(ufficio(tenantA), rossi, "{\"name\":\"Rossi\"}").andExpect(status().isOk());
    }
}
