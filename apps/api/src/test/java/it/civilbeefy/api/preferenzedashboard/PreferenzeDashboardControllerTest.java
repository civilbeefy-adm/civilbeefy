package it.civilbeefy.api.preferenzedashboard;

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
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

@AutoConfigureMockMvc
class PreferenzeDashboardControllerTest extends TestIntegrazioneBase {

    static final String BASE = "/api/dashboard/preferences";

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;

    UUID tenantA;
    UUID tenantB;
    JwtRequestPostProcessor anna;
    JwtRequestPostProcessor bruno;
    JwtRequestPostProcessor carla;

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        String suffisso = UUID.randomUUID().toString();
        anna = JwtDiTest.person(tenantA, "anna-" + suffisso, "Anna", "anna@example.com", "viewer");
        bruno = JwtDiTest.person(tenantA, "bruno-" + suffisso, "Bruno", "bruno@example.com", "viewer");
        carla = JwtDiTest.person(tenantB, "carla-" + suffisso, "Carla", "carla@example.com", "viewer");
    }

    static String layout(String dimensione) {
        return """
                {"layout":{"versione":1,"blocchi":[
                  {"id":"da-fare","visibile":true,"ordine":0,"dimensione":"%s"},
                  {"id":"accessi-rapidi","visibile":false,"ordine":1,"dimensione":"piccola"}]}}
                """.formatted(dimensione);
    }

    ResultActions salva(JwtRequestPostProcessor jwt, UUID id, String json) throws Exception {
        return mvc.perform(put(BASE + "/" + id).with(jwt).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @Test
    void senzaPreferenzeLaLetturaRispondeNoContent() throws Exception {
        mvc.perform(get(BASE).with(anna)).andExpect(status().isNoContent());
    }

    @Test
    void senzaAutenticazioneRispondeNonAutorizzato() throws Exception {
        mvc.perform(get(BASE)).andExpect(status().isUnauthorized());
    }

    @Test
    void upsertELettura_ilSecondoPutSostituisce() throws Exception {
        UUID id = UUID.randomUUID();
        salva(anna, id, layout("media")).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.layout.blocchi[0].dimensione").value("media"));
        salva(anna, id, layout("grande")).andExpect(status().isOk());

        mvc.perform(get(BASE).with(anna)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.layout.versione").value(1))
                .andExpect(jsonPath("$.layout.blocchi[0].dimensione").value("grande"))
                .andExpect(jsonPath("$.layout.blocchi[1].visibile").value(false));
    }

    @Test
    void unUtenteNonVedeNeModificaLePreferenzeDiUnAltroDelloStessoTenant() throws Exception {
        UUID id = UUID.randomUUID();
        salva(anna, id, layout("media")).andExpect(status().isOk());

        mvc.perform(get(BASE).with(bruno)).andExpect(status().isNoContent());
        salva(bruno, id, layout("grande")).andExpect(status().isNotFound());
        mvc.perform(delete(BASE + "/" + id).with(bruno)).andExpect(status().isNoContent());

        mvc.perform(get(BASE).with(anna)).andExpect(status().isOk())
                .andExpect(jsonPath("$.layout.blocchi[0].dimensione").value("media"));
    }

    @Test
    void unTenantNonVedeLePreferenzeDiUnAltro() throws Exception {
        UUID id = UUID.randomUUID();
        salva(anna, id, layout("media")).andExpect(status().isOk());

        mvc.perform(get(BASE).with(carla)).andExpect(status().isNoContent());
        // l'id di un altro tenant non è visibile (RLS): non si può né sovrascrivere né cancellare
        salva(carla, id, layout("grande")).andExpect(status().is4xxClientError());
        mvc.perform(delete(BASE + "/" + id).with(carla)).andExpect(status().isNoContent());
        mvc.perform(get(BASE).with(anna)).andExpect(status().isOk())
                .andExpect(jsonPath("$.layout.blocchi[0].dimensione").value("media"));
    }

    @Test
    void deleteRipetutoRispondeSempreNoContent() throws Exception {
        UUID id = UUID.randomUUID();
        salva(anna, id, layout("media")).andExpect(status().isOk());

        mvc.perform(delete(BASE + "/" + id).with(anna)).andExpect(status().isNoContent());
        mvc.perform(delete(BASE + "/" + id).with(anna)).andExpect(status().isNoContent());
        mvc.perform(delete(BASE + "/" + UUID.randomUUID()).with(anna)).andExpect(status().isNoContent());
        mvc.perform(get(BASE).with(anna)).andExpect(status().isNoContent());
    }

    @Test
    void dopoLaCancellazioneSiPuRicreareESiRiattivaLoStessoId() throws Exception {
        UUID id = UUID.randomUUID();
        salva(anna, id, layout("media")).andExpect(status().isOk());
        mvc.perform(delete(BASE + "/" + id).with(anna)).andExpect(status().isNoContent());

        salva(anna, UUID.randomUUID(), layout("grande")).andExpect(status().isOk());
        salva(anna, id, layout("piccola")).andExpect(status().isOk()); // riattiva il vecchio id, sostituisce l'altro
        mvc.perform(get(BASE).with(anna)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.layout.blocchi[0].dimensione").value("piccola"));
    }

    @Test
    void unSecondoDispositivoConUnAltroIdSostituisceLaDisposizione() throws Exception {
        UUID primo = UUID.randomUUID();
        UUID secondo = UUID.randomUUID();
        salva(anna, primo, layout("media")).andExpect(status().isOk());
        salva(anna, secondo, layout("grande")).andExpect(status().isOk());

        mvc.perform(get(BASE).with(anna)).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(secondo.toString()));
    }

    @Test
    void layoutNonValidoRispondeBadRequest() throws Exception {
        UUID id = UUID.randomUUID();
        String[] errati = {
                "{}",
                "{\"layout\":null}",
                "{\"layout\":[]}",
                "{\"layout\":{\"blocchi\":[]}}",
                "{\"layout\":{\"versione\":1}}",
                "{\"layout\":{\"versione\":1,\"blocchi\":[{\"id\":\"a\",\"visibile\":\"si\",\"ordine\":0,\"dimensione\":\"media\"}]}}",
                "{\"layout\":{\"versione\":1,\"blocchi\":[{\"id\":\"a b\",\"visibile\":true,\"ordine\":0,\"dimensione\":\"media\"}]}}",
                "{\"layout\":{\"versione\":1,\"blocchi\":[{\"id\":\"a\",\"visibile\":true,\"ordine\":-1,\"dimensione\":\"media\"}]}}",
                "{\"layout\":{\"versione\":1,\"blocchi\":[{\"id\":\"a\",\"visibile\":true,\"ordine\":0,\"dimensione\":\"media\",\"x\":1}]}}",
                "{\"layout\":{\"versione\":1,\"extra\":1,\"blocchi\":[]}}",
                "{\"layout\":{\"versione\":1,\"blocchi\":[{\"id\":\"a\",\"visibile\":true,\"ordine\":0,\"dimensione\":\"m\"},"
                        + "{\"id\":\"a\",\"visibile\":true,\"ordine\":1,\"dimensione\":\"m\"}]}}",
                "non è json"
        };
        for (String json : errati) {
            salva(anna, id, json).andExpect(status().isBadRequest());
        }
        mvc.perform(get(BASE).with(anna)).andExpect(status().isNoContent());
    }

    @Test
    void layoutTroppoGrandeRispondeBadRequest() throws Exception {
        String json = "{\"layout\":{\"versione\":1,\"blocchi\":[],\"nota\":\"" + "x".repeat(ValidatoreLayout.MAX_BYTE)
                + "\"}}";
        salva(anna, UUID.randomUUID(), json).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString("troppo grande")));
    }
}
