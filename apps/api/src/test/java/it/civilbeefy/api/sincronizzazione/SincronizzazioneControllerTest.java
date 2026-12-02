package it.civilbeefy.api.sincronizzazione;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.jayway.jsonpath.JsonPath;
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
class SincronizzazioneControllerTest extends TestIntegrazioneBase {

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

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        DatiDiTest.registraEntitaDiProva();
    }

    /** Crea un allegato confermato (URL di caricamento + conferma), come farebbe un client reale. */
    private void creaAllegato(UUID tenant, String role, UUID id, String filename) throws Exception {
        mvc.perform(post("/api/attachments/upload-url").with(JwtDiTest.user(tenant, role))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"id\":\"" + id + "\",\"entityType\":\"" + DatiDiTest.ENTITA_DI_PROVA
                        + "\",\"entityId\":\"" + UUID.randomUUID() + "\",\"filename\":\"" + filename
                        + "\",\"mimeType\":\"image/jpeg\",\"sizeBytes\":1024}"))
                .andExpect(status().isOk());
        mvc.perform(put("/api/attachments/" + id).with(JwtDiTest.user(tenant, role))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"sha256\":\"" + "a".repeat(64) + "\"}"))
                .andExpect(status().isOk());
    }

    private ResultActions eliminaAllegato(UUID tenant, String role, UUID id) throws Exception {
        return mvc.perform(delete("/api/attachments/" + id).with(JwtDiTest.user(tenant, role)));
    }

    private ResultActions sync(JwtRequestPostProcessor jwt, String cursor, Integer limit) throws Exception {
        var request = get("/api/sync/changes").with(jwt);
        if (cursor != null) {
            request = request.param("cursor", cursor);
        }
        if (limit != null) {
            request = request.param("limit", String.valueOf(limit));
        }
        return mvc.perform(request);
    }

    private String body(ResultActions result) throws Exception {
        return result.andReturn().getResponse().getContentAsString();
    }

    private <T> T read(ResultActions result, String path) throws Exception {
        return JsonPath.read(body(result), path);
    }

    @Test
    void changesIncludeCreatedRecordsAndTombstones() throws Exception {
        UUID active = UUID.randomUUID();
        UUID deleted = UUID.randomUUID();
        creaAllegato(tenantA, "admin", active, "attivo.jpg");
        creaAllegato(tenantA, "admin", deleted, "da-cancellare.jpg");
        eliminaAllegato(tenantA, "admin", deleted).andExpect(status().isNoContent());

        ResultActions result = sync(JwtDiTest.user(tenantA, "admin"), null, null).andExpect(status().isOk());
        List<Map<String, Object>> changes = read(result, "$.entities.attachments");
        assertThat(changes).hasSize(2);

        Map<String, Object> activeChange = changes.stream().filter(c -> c.get("id").equals(active.toString()))
                .findFirst().orElseThrow();
        assertThat(activeChange.get("deleted")).isEqualTo(false);
        assertThat(((Map<?, ?>) activeChange.get("data")).get("originalFilename")).isEqualTo("attivo.jpg");

        Map<String, Object> deletedChange = changes.stream().filter(c -> c.get("id").equals(deleted.toString()))
                .findFirst().orElseThrow();
        assertThat(deletedChange.get("deleted")).isEqualTo(true);
        assertThat(deletedChange.get("data")).isNull();
    }

    @Test
    void cursorSkipsChangesAlreadySeen() throws Exception {
        creaAllegato(tenantA, "admin", UUID.randomUUID(), "prima.jpg");
        ResultActions first = sync(JwtDiTest.user(tenantA, "admin"), null, null).andExpect(status().isOk());
        String cursor = read(first, "$.cursor");

        UUID second = UUID.randomUUID();
        creaAllegato(tenantA, "admin", second, "seconda.jpg");

        sync(JwtDiTest.user(tenantA, "admin"), cursor, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.attachments.length()").value(1))
                .andExpect(jsonPath("$.entities.attachments[0].id").value(second.toString()));
    }

    @Test
    void pagesWhenMoreChangesThanTheLimit() throws Exception {
        for (int i = 0; i < 3; i++) {
            creaAllegato(tenantA, "admin", UUID.randomUUID(), "foto-" + i + ".jpg");
        }

        ResultActions firstPage = sync(JwtDiTest.user(tenantA, "admin"), null, 2)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.entities.attachments.length()").value(2));
        String cursor = read(firstPage, "$.cursor");

        sync(JwtDiTest.user(tenantA, "admin"), cursor, 2)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.entities.attachments.length()").value(1));
    }

    @Test
    void tenantsDoNotSeeEachOthersChanges() throws Exception {
        creaAllegato(tenantA, "admin", UUID.randomUUID(), "di-a.jpg");

        sync(JwtDiTest.user(tenantB, "admin"), null, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.attachments.length()").value(0));
    }

    @Test
    void entityIsOmittedWithoutTheReadPermission() throws Exception {
        sync(JwtDiTest.user(tenantA), null, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.attachments").doesNotExist());
    }

    /**
     * {@code attachments:read} da solo non basta: una riga si vede solo se si ha anche il
     * permesso di lettura della sua {@code entityType} (qui l'entità di prova, che richiede
     * {@code assistant:use}) — altrimenti {@code viewer} vedrebbe da qui i metadati degli
     * allegati di un'entità che non può leggere direttamente.
     */
    @Test
    void attachmentRowIsFilteredByItsLinkedEntityPermission() throws Exception {
        creaAllegato(tenantA, "admin", UUID.randomUUID(), "foto.jpg");

        // operator ha sia attachments:read sia il permesso dell'entità di prova: la vede.
        sync(JwtDiTest.user(tenantA, "operator"), null, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.attachments.length()").value(1));

        // viewer ha attachments:read ma non il permesso dell'entità: non deve vederla.
        sync(JwtDiTest.user(tenantA, "viewer"), null, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entities.attachments.length()").value(0));
    }

    @Test
    void malformedCursorIsRejected() throws Exception {
        sync(JwtDiTest.user(tenantA, "admin"), "non-un-cursore-valido!!", null).andExpect(status().isBadRequest());
    }
}
