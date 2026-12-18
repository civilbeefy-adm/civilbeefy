package it.civilbeefy.api.fornitori;

import static org.assertj.core.api.Assertions.assertThat;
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
 * Richieste di offerta (voce 1.18b): i sei passi, le offerte con il prezzo per riga e il totale calcolato, l'ordine con
 * il fornitore abbinato all'Indagine di mercato, i passaggi non più ammessi (coda offline), le riaperture, gli importi
 * nascosti a chi non chiede né lavora le richieste, messaggi e notifiche, isolamento tra aziende, cancellazione
 * ripetibile.
 */
@AutoConfigureMockMvc
class RichiestaOffertaTest extends TestIntegrazioneBase {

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
    final UUID riga1 = UUID.randomUUID();
    final UUID riga2 = UUID.randomUUID();

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "pro", Set.of(), 100);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> {
                ruoli.assicuraRuoli(t);
                for (String[] u : new String[][] { { "u-admin", "admin" }, { "u-cc", "admin" },
                        { "u-amm", "amministrativo" } }) {
                    jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                            u[0], t, u[1]);
                    jdbc.update("INSERT INTO app_users (tenant_id, user_id, name) VALUES (?, ?, ?)", t, u[0], u[0]);
                }
            });
        }
        sito = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + sito).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-1","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """)).andExpect(status().isOk());
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    /** Capocantiere: chiede le offerte. */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Carla Capo", "cc@example.com", "fornitori-offerte:view",
                "fornitori-offerte:edit");
    }

    /** Amministrativo: ufficio approvvigionamenti. */
    private JwtRequestPostProcessor ufficio() {
        return JwtDiTest.person(tenantA, "u-amm", "Anna Uff", "u@example.com", "fornitori-offerte:view",
                "quote-requests:manage", "fornitori-indagine:view", "fornitori-indagine:edit");
    }

    private ResultActions salva(JwtRequestPostProcessor chi, UUID id, String extra) throws Exception {
        return mvc.perform(put("/api/quote-requests/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content(richiesta(id, extra)));
    }

    private String richiesta(UUID id, String extra) {
        return """
                {"siteId":"%s","code":"RDO-2612-%s","description":"Calcestruzzo e ferro per il getto",
                 "category":"materials","neededBy":"2026-12-28","urgency":"urgent",
                 "lines":[{"id":"%s","description":"Calcestruzzo C25/30","quantity":30,"unit":"m³"},
                          {"id":"%s","description":"Ferro B450C","quantity":2000,"unit":"kg"}]%s}
                """.formatted(sito, id.toString().substring(0, 4).toUpperCase().replaceAll("[^A-Z0-9]", "X"), riga1,
                riga2, extra);
    }

    private int notifiche(String utente) {
        return ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id "
                        + "WHERE r.user_id = ? AND n.type = 'quote-request'", Integer.class, utente));
    }

    @Test
    void seiPassiOffertePerRigaOrdineEArrivo() throws Exception {
        UUID fornitore = UUID.randomUUID();
        mvc.perform(put("/api/suppliers/" + fornitore).with(ufficio()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Beton Sud S.r.l.","category":"materials","keywords":"calcestruzzo"}
                        """)).andExpect(status().isOk());
        UUID id = UUID.randomUUID();
        salva(capocantiere(tenantA), id, "").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("sent")).andExpect(jsonPath("$.requestedBy").value("u-cc"));
        salva(capocantiere(tenantA), id, "").andExpect(status().isOk());
        assertThat(notifiche("u-amm")).isEqualTo(1);

        salva(ufficio(), id, ",\"status\":\"taken\"").andExpect(status().isOk());
        salva(ufficio(), id, """
                ,"status":"requested","suppliers":[{"name":"Beton Sud S.r.l.","supplierId":"%s"},{"name":"Calce Nord"}]
                """.formatted(fornitore)).andExpect(status().isOk()).andExpect(jsonPath("$.suppliers.length()").value(2));
        UUID offerta = UUID.randomUUID();
        String offerte = """
                ,"suppliers":[{"name":"Beton Sud S.r.l."},{"name":"Calce Nord"}],
                 "offers":[{"id":"%s","supplierName":"Beton Sud srl","deliveryDate":"2026-12-27",
                            "lines":[{"lineId":"%s","unitPrice":95},{"lineId":"%s","unitPrice":0.9}]},
                           {"id":"%s","supplierName":"Calce Nord","amount":5000}]
                """.formatted(offerta, riga1, riga2, UUID.randomUUID());
        salva(ufficio(), id, offerte + ",\"status\":\"received\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.offers[0].amount").value(4650.0))
                .andExpect(jsonPath("$.offers[1].amount").value(5000));
        // Il capocantiere vede gli importi (decisione 3); chi vede soltanto la voce no.
        mvc.perform(get("/api/quote-requests").with(capocantiere(tenantA)))
                .andExpect(jsonPath("$[0].offers[0].amount").value(4650.0));
        mvc.perform(get("/api/quote-requests").with(JwtDiTest.person(tenantA, "u-admin", "Vede", "v@example.com",
                "fornitori-offerte:view"))).andExpect(jsonPath("$[0].offers[0].amount").doesNotExist())
                .andExpect(jsonPath("$[0].offers[0].lines[0].unitPrice").doesNotExist());

        // Ordinare senza scegliere l'offerta non si può.
        salva(ufficio(), id, offerte + ",\"status\":\"ordered\"").andExpect(status().isUnprocessableEntity());
        salva(ufficio(), id, offerte + ",\"status\":\"ordered\",\"chosenOfferId\":\"" + offerta + "\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.chosenSupplier").value("Beton Sud srl"))
                .andExpect(jsonPath("$.chosenSupplierId").value(fornitore.toString()))
                .andExpect(jsonPath("$.expectedDelivery").value("2026-12-27"))
                .andExpect(jsonPath("$.orderedOn").exists());
        assertThat(notifiche("u-cc")).isEqualTo(4);

        // L'arrivo lo segna il capocantiere: il resto della richiesta che manda non cambia niente.
        salva(capocantiere(tenantA), id, ",\"status\":\"arrived\",\"arrivedOn\":\"2026-12-27\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("arrived"))
                .andExpect(jsonPath("$.arrivedOn").value("2026-12-27"))
                .andExpect(jsonPath("$.offers.length()").value(2))
                .andExpect(jsonPath("$.chosenOfferId").value(offerta.toString()));

        mvc.perform(get("/api/quote-request-events").with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.length()").value(6))
                .andExpect(jsonPath("$[0].statusTo").value("sent"))
                .andExpect(jsonPath("$[4].text").value("Ordinato a Beton Sud srl, consegna prevista il 27/12/2026"));
        // L'azienda ordinata entra nell'elenco unico con «Trovata in: Richieste di offerta».
        mvc.perform(get("/api/suppliers").with(ufficio()))
                .andExpect(jsonPath("$[?(@.name == 'Beton Sud S.r.l.')].foundIn[0]").value("orders"));
    }

    @Test
    void passaggiNonPiuAmmessiERiaperture() throws Exception {
        UUID id = UUID.randomUUID();
        // L'ufficio non crea richieste (decisione 2).
        salva(ufficio(), id, "").andExpect(status().isForbidden());
        salva(capocantiere(tenantA), id, "").andExpect(status().isOk());

        // Annullata dal capocantiere e riaperta: torna inviata.
        salva(capocantiere(tenantA), id, ",\"status\":\"cancelled\"").andExpect(status().isOk());
        salva(ufficio(), id, ",\"status\":\"taken\"").andExpect(status().isUnprocessableEntity());
        salva(capocantiere(tenantA), id, ",\"status\":\"sent\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("sent"));

        // Presa in carico: il capocantiere che l'annulla dalla coda offline arriva tardi, e non la corregge più.
        salva(ufficio(), id, ",\"status\":\"taken\"").andExpect(status().isOk());
        salva(capocantiere(tenantA), id, ",\"status\":\"cancelled\"").andExpect(status().isUnprocessableEntity());
        mvc.perform(put("/api/quote-requests/" + id).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON)
                .content(richiesta(id, "").replace("Calcestruzzo e ferro", "Altro"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.description").value("Calcestruzzo e ferro per il getto"));

        // Respinta solo con il motivo; riaperta dall'ufficio torna al passo in cui era.
        salva(ufficio(), id, ",\"status\":\"rejected\"").andExpect(status().isUnprocessableEntity());
        salva(ufficio(), id, ",\"status\":\"rejected\",\"rejectionReason\":\"Materiale già in magazzino\"")
                .andExpect(status().isOk()).andExpect(jsonPath("$.previousStatus").value("taken"));
        salva(capocantiere(tenantA), id, ",\"status\":\"taken\"").andExpect(status().isUnprocessableEntity());
        salva(ufficio(), id, ",\"status\":\"received\"").andExpect(status().isUnprocessableEntity());
        salva(ufficio(), id, ",\"status\":\"taken\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.rejectionReason").doesNotExist());

        // Un materiale che non è nell'Elenco materiali non passa.
        mvc.perform(put("/api/quote-requests/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content(richiesta(UUID.randomUUID(), "")
                        .replace("\"description\":\"Ferro", "\"materialId\":\"" + UUID.randomUUID()
                                + "\",\"description\":\"Ferro"))).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void messaggiIdempotentiConAvviso() throws Exception {
        UUID id = UUID.randomUUID();
        salva(capocantiere(tenantA), id, "").andExpect(status().isOk());
        UUID msg = UUID.randomUUID();
        String corpo = "{\"requestId\":\"" + id + "\",\"text\":\"Serve anche la pompa\"}";
        for (int i = 0; i < 2; i++) {
            mvc.perform(put("/api/quote-request-events/" + msg).with(capocantiere(tenantA))
                    .contentType(MediaType.APPLICATION_JSON).content(corpo)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.kind").value("message"));
        }
        assertThat(notifiche("u-amm")).isEqualTo(2);
        mvc.perform(put("/api/quote-request-events/" + UUID.randomUUID()).with(ufficio())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"requestId\":\"" + id + "\",\"text\":\"Va bene\"}")).andExpect(status().isOk());
        assertThat(notifiche("u-cc")).isEqualTo(1);
        mvc.perform(get("/api/quote-request-events").with(ufficio())).andExpect(jsonPath("$.length()").value(3));
    }

    @Test
    void isolamentoTraAziendeECancellazioneRipetibile() throws Exception {
        UUID id = UUID.randomUUID();
        salva(capocantiere(tenantA), id, "").andExpect(status().isOk());
        mvc.perform(get("/api/quote-requests").with(capocantiere(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/quote-request-events").with(capocantiere(tenantB)))
                .andExpect(jsonPath("$.length()").value(0));
        // Il cantiere dell'altra azienda non esiste per B: niente richiesta, niente modifica di quella di A.
        salva(capocantiere(tenantB), id, ",\"status\":\"cancelled\"").andExpect(status().isUnprocessableEntity());
        mvc.perform(get("/api/quote-requests").with(capocantiere(tenantA)))
                .andExpect(jsonPath("$[0].status").value("sent"));

        mvc.perform(delete("/api/quote-requests/" + id).with(capocantiere(tenantA))).andExpect(status().isForbidden());
        mvc.perform(delete("/api/quote-requests/" + id).with(ufficio())).andExpect(status().isNoContent());
        mvc.perform(delete("/api/quote-requests/" + id).with(ufficio())).andExpect(status().isNoContent());
        mvc.perform(get("/api/quote-requests").with(capocantiere(tenantA))).andExpect(jsonPath("$.length()").value(0));
        salva(capocantiere(tenantA), id, "").andExpect(status().isNotFound());
    }
}
