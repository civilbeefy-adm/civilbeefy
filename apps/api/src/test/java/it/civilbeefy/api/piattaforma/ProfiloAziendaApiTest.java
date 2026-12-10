package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Dati dell'azienda modificabili dalla Proprietà e avviso alla console con i campi cambiati. */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class ProfiloAziendaApiTest extends TestIntegrazioneBase {

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired ObjectMapper json;
    @MockitoBean ArchivioAllegati archivio;
    @MockitoBean ArchivioContratti archivioContratti;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.failCreate = false;
        org.mockito.Mockito.when(archivioContratti.configurato()).thenReturn(true);
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    JwtRequestPostProcessor proprieta(UUID tenant) {
        return JwtDiTest.person(tenant, "prop-1", "Paola Proprietaria", "paola@example.com", "company:manage");
    }

    UUID nuovaAzienda() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(PiattaformaApiTest.newTenantJson(id, "az-" + id.toString().substring(0, 8), 3)))
                .andExpect(status().isCreated());
        return id;
    }

    String corpo(String citta, String iva) {
        return """
                {"vatNumber":"%s","taxCode":null,"email":"info@rossi.example","sdiCode":"ABC1234","pec":null,
                 "street":"Via Roma 1","postalCode":"20100","city":"%s","province":"MI","country":"IT","notes":null}
                """.formatted(iva, citta);
    }

    @Test
    void soloChiHaIlPermessoVedeEModificaLAnagrafica() throws Exception {
        UUID id = nuovaAzienda();
        mvc.perform(get("/api/company/profile").with(JwtDiTest.user(id, "viewer"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/company/profile")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/company/profile").with(proprieta(id))).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Rossi S.r.l."))
                .andExpect(jsonPath("$.profile.vatNumber").isNotEmpty());
    }

    @Test
    void laModificaAggiornaIDatiEAvvisaLaConsoleConICampiCambiati() throws Exception {
        UUID id = nuovaAzienda();
        JsonNode prima = json.readTree(mvc.perform(get("/api/company/profile").with(proprieta(id)))
                .andReturn().getResponse().getContentAsString()).path("profile");
        String iva = prima.path("vatNumber").asText();

        mvc.perform(put("/api/company/profile").with(proprieta(id)).contentType(MediaType.APPLICATION_JSON)
                        .content(corpo("Torino", iva)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.profile.city").value("Torino"));

        // Una modifica identica non genera un secondo avviso.
        mvc.perform(put("/api/company/profile").with(proprieta(id)).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Torino", iva))).andExpect(status().isOk());

        JsonNode avvisi = json.readTree(mvc.perform(get("/api/platform/notifications").with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode mia = null;
        for (JsonNode n : avvisi.path("items")) {
            if (n.path("tenantId").asText().equals(id.toString())) {
                assertThat(mia).as("un solo avviso per la stessa modifica").isNull();
                mia = n;
            }
        }
        assertThat(mia).isNotNull();
        assertThat(mia.path("tenantName").asText()).isEqualTo("Rossi S.r.l.");
        assertThat(mia.path("actorName").asText()).isEqualTo("Paola Proprietaria");
        assertThat(mia.path("readAt").isNull()).isTrue();
        JsonNode citta = null;
        for (JsonNode c : mia.path("changes")) {
            if (c.path("field").asText().equals("city")) {
                citta = c;
            }
        }
        assertThat(citta).isNotNull();
        assertThat(citta.path("to").asText()).isEqualTo("Torino");
        assertThat(avvisi.path("unread").asInt()).isPositive();

        // Registro della console: voce con valore vecchio e nuovo.
        JsonNode registro = json.readTree(mvc.perform(get("/api/platform/tenants/{id}/audit", id).with(admin()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode voce = null;
        for (JsonNode e : registro) {
            if (e.path("action").asText().equals("profile.update-by-owner")) {
                assertThat(voce).as("una sola voce di registro").isNull();
                voce = e;
            }
        }
        assertThat(voce).isNotNull();
        assertThat(voce.path("actorName").asText()).isEqualTo("Paola Proprietaria");
        assertThat(voce.at("/details/changes/0/to").asText()).isNotEmpty();

        mvc.perform(post("/api/platform/notifications/{id}/read", mia.path("id").asText()).with(admin()))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/platform/notifications/read-all").with(admin())).andExpect(status().isNoContent());
        mvc.perform(get("/api/platform/notifications").with(admin())).andExpect(jsonPath("$.unread").value(0));
    }

    @Test
    void validazioneEPartitaIvaDiUnAltraAzienda() throws Exception {
        UUID a = nuovaAzienda();
        UUID b = nuovaAzienda();
        String ivaB = json.readTree(mvc.perform(get("/api/company/profile").with(proprieta(b)))
                .andReturn().getResponse().getContentAsString()).path("profile").path("vatNumber").asText();
        mvc.perform(put("/api/company/profile").with(proprieta(a)).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Milano", "12345678901"))).andExpect(status().isBadRequest());
        mvc.perform(put("/api/company/profile").with(proprieta(a)).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Milano", ivaB))).andExpect(status().isConflict());
    }

    @Test
    void ilTokenDellAziendaNonApreLeNotificheDellaConsole() throws Exception {
        UUID id = nuovaAzienda();
        mvc.perform(get("/api/platform/notifications").with(proprieta(id))).andExpect(status().isForbidden());
    }
}
