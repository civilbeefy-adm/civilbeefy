package it.civilbeefy.api.attrezzature;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.ia.ProviderIa;
import it.civilbeefy.api.ia.RispostaIa;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Fatture di manutenzione dei mezzi (voce 1.16e): righe per mezzo, chiusura della segnalazione collegata, prossima
 * manutenzione, riga «Manutenzioni» senza importi per chi non ha la voce, permessi, lettura con IA, officina
 * nell'Indagine di mercato, isolamento tra aziende, cancellazione ripetibile.
 */
@AutoConfigureMockMvc
class FatturaManutenzioneTest extends TestIntegrazioneBase {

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

    @MockitoBean
    ProviderIa provider;

    UUID tenantA;
    UUID tenantB;
    UUID sito;
    UUID escavatore;
    UUID rullo;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of("aiAssistant"), 100);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cc", "u-amm" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-1","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
        escavatore = mezzo(tenantA, "Escavatore 14 t", "AB123CD");
        rullo = mezzo(tenantA, "Rullo compattatore", "RC-77");
        when(provider.name()).thenReturn("gemini");
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    /** Amministrativo: carica le fatture e vede il parco. */
    private JwtRequestPostProcessor ufficio(UUID tenant) {
        return JwtDiTest.person(tenant, "u-amm", "Anna Uff", "u@example.com", "fornitori-fatture:view",
                "fornitori-fatture:edit", "attrezzature-parco:view", "fornitori-indagine:view", "attachments:read",
                "attachments:write");
    }

    /** Capocantiere: vede il parco e gestisce le segnalazioni, non la voce «Fatture manutenzioni». */
    private JwtRequestPostProcessor capocantiere() {
        return JwtDiTest.person(tenantA, "u-cc", "Carla Capo", "cc@example.com", "attrezzature-parco:view",
                "attrezzature-segnalazioni:view", "attrezzature-segnalazioni:edit", "attachments:read",
                "attachments:write");
    }

    private UUID mezzo(UUID tenant, String nome, String targa) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/equipment/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"%s","category":"Movimento terra","origin":"owned","detailed":true,"quantity":1,
                         "serial":"%s","hourlyCost":45}
                        """.formatted(nome, targa))).andExpect(status().isOk());
        return id;
    }

    private ResultActions salva(JwtRequestPostProcessor chi, UUID id, String json) throws Exception {
        return mvc.perform(put("/api/equipment-maintenance-invoices/" + id).with(chi)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private String fattura(String righe) {
        return """
                {"supplierName":"Officina Bianchi snc","invoiceNumber":"F-12","invoiceDate":"2026-12-10",
                 "lines":[%s]}
                """.formatted(righe);
    }

    private static String riga(UUID mezzo, String tipo, String importo, String extra) {
        return """
                {"id":"%s","equipmentId":"%s","kind":"%s","description":"Tagliando e filtri","taxableAmount":%s%s}
                """.formatted(UUID.randomUUID(), mezzo, tipo, importo, extra);
    }

    @Test
    void righePerMezzoProssimaManutenzioneEIdempotenza() throws Exception {
        UUID id = UUID.randomUUID();
        String corpo = fattura(riga(escavatore, "ordinary", "350.50", ",\"nextMaintenanceDue\":\"2027-06-30\"")
                + "," + riga(rullo, "repair", "120", ""));
        salva(ufficio(tenantA), id, corpo).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(470.5));
        salva(ufficio(tenantA), id, corpo).andExpect(status().isOk());
        mvc.perform(get("/api/equipment-maintenance-invoices").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].lines.length()").value(2));

        // Ogni mezzo vede la sua quota; il capocantiere senza importi.
        mvc.perform(get("/api/equipment/" + escavatore + "/maintenance").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].taxableAmount").value(350.5))
                .andExpect(jsonPath("$[0].supplierName").value("Officina Bianchi snc"));
        mvc.perform(get("/api/equipment/" + rullo + "/maintenance").with(capocantiere()))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].kind").value("repair"))
                .andExpect(jsonPath("$[0].taxableAmount").doesNotExist());
        String scadenza = ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT maintenance_due::text FROM equipment WHERE id = ?", String.class, escavatore));
        assertThat(scadenza).isEqualTo("2027-06-30");

        // L'officina compare nell'Indagine di mercato a chi ha la voce.
        mvc.perform(get("/api/suppliers").with(ufficio(tenantA)))
                .andExpect(jsonPath("$[0].name").value("Officina Bianchi snc"))
                .andExpect(jsonPath("$[0].foundIn[0]").value("maintenance"));
    }

    @Test
    void chiudeLaSegnalazioneCollegataConIlCosto() throws Exception {
        UUID segnalazione = UUID.randomUUID();
        mvc.perform(put("/api/equipment-reports/" + segnalazione).with(capocantiere())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"equipmentId":"%s","siteId":"%s","kind":"fault","description":"Perde olio"}
                        """.formatted(escavatore, sito))).andExpect(status().isOk());
        mvc.perform(get("/api/equipment").with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.id=='" + escavatore + "')].condition").value("fault"));

        mvc.perform(get("/api/equipment-maintenance-invoices/open-reports").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].description").value("Perde olio"));
        UUID id = UUID.randomUUID();
        String corpo = fattura(riga(escavatore, "repair", "800", ",\"reportId\":\"" + segnalazione + "\""));
        salva(ufficio(tenantA), id, corpo).andExpect(status().isOk());
        salva(ufficio(tenantA), id, corpo).andExpect(status().isOk());

        mvc.perform(get("/api/equipment-reports").with(capocantiere()))
                .andExpect(jsonPath("$[0].status").value("closed"))
                .andExpect(jsonPath("$[0].outcome").value("Tagliando e filtri"));
        mvc.perform(get("/api/equipment-maintenance-invoices/open-reports").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(0));
        BigDecimal costo = ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT cost FROM equipment_reports WHERE id = ?", BigDecimal.class, segnalazione));
        assertThat(costo).isEqualByComparingTo("800");
        mvc.perform(get("/api/equipment").with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.id=='" + escavatore + "')].condition").value("ok"));

        // Una segnalazione di un altro mezzo non si collega.
        salva(ufficio(tenantA), UUID.randomUUID(), fattura(riga(rullo, "repair", "10",
                ",\"reportId\":\"" + segnalazione + "\""))).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void permessiValidazioneEIsolamento() throws Exception {
        UUID id = UUID.randomUUID();
        String corpo = fattura(riga(escavatore, "ordinary", "100", ""));
        salva(capocantiere(), id, corpo).andExpect(status().isForbidden());
        mvc.perform(get("/api/equipment-maintenance-invoices").with(capocantiere())).andExpect(status().isForbidden());
        salva(ufficio(tenantA), id, fattura("")).andExpect(status().isBadRequest());
        salva(ufficio(tenantA), id, fattura(riga(UUID.randomUUID(), "ordinary", "1", "")))
                .andExpect(status().isUnprocessableEntity());
        salva(ufficio(tenantA), id, fattura(riga(escavatore, "lavaggio", "1", ""))).andExpect(status().isBadRequest());

        salva(ufficio(tenantA), id, corpo).andExpect(status().isOk());
        // Un'altra azienda non vede la fattura né usa i mezzi di A.
        mvc.perform(get("/api/equipment-maintenance-invoices").with(ufficio(tenantB)))
                .andExpect(jsonPath("$.length()").value(0));
        salva(ufficio(tenantB), UUID.randomUUID(), corpo).andExpect(status().isUnprocessableEntity());
        salva(ufficio(tenantB), id, corpo).andExpect(status().is4xxClientError());

        mvc.perform(delete("/api/equipment-maintenance-invoices/" + id).with(ufficio(tenantA)))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/equipment-maintenance-invoices/" + id).with(ufficio(tenantA)))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/equipment/" + escavatore + "/maintenance").with(ufficio(tenantA)))
                .andExpect(jsonPath("$.length()").value(0));
        salva(ufficio(tenantA), id, corpo).andExpect(status().isConflict());
    }

    @Test
    void letturaConIaAbbinaIMezziPerTarga() throws Exception {
        when(provider.chat(any())).thenReturn(new RispostaIa("""
                {"fornitore":"Officina Bianchi snc","numero":"F-12","data":"2026-12-10",
                 "righe":[{"mezzo":"Escavatore 14 t — AB123CD","tipo":"ordinary","descrizione":"Tagliando",
                           "imponibile":"350,5"},
                          {"mezzo":"rc-77","tipo":"lavaggio","descrizione":"Cingoli","imponibile":120},
                          {"mezzo":"Gru a torre","tipo":"repair","descrizione":"Fune","imponibile":null}]}
                """, List.of(), "finto", 100, 20, BigDecimal.ZERO));
        String pdf = Base64.getEncoder().encodeToString("%PDF-1.4".getBytes());
        mvc.perform(post("/api/equipment-maintenance-invoices/read").with(ufficio(tenantA))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mimeType\":\"application/pdf\",\"data\":\"" + pdf + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.supplierName").value("Officina Bianchi snc"))
                .andExpect(jsonPath("$.invoiceDate").value("2026-12-10"))
                .andExpect(jsonPath("$.lines[0].equipmentId").value(escavatore.toString()))
                .andExpect(jsonPath("$.lines[0].taxableAmount").value(350.5))
                .andExpect(jsonPath("$.lines[1].equipmentId").value(rullo.toString()))
                .andExpect(jsonPath("$.lines[1].kind").value("other"))
                .andExpect(jsonPath("$.lines[2].equipmentId").doesNotExist())
                .andExpect(jsonPath("$.lines[2].equipmentText").value("Gru a torre"));
        // Piano senza IA.
        mvc.perform(post("/api/equipment-maintenance-invoices/read").with(ufficio(tenantB))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"mimeType\":\"application/pdf\",\"data\":\"" + pdf + "\"}"))
                .andExpect(status().isForbidden());
    }
}
