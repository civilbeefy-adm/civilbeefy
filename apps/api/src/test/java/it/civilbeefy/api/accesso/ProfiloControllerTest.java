package it.civilbeefy.api.accesso;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

@AutoConfigureMockMvc
class ProfiloControllerTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;

    @Test
    void returnsProfileAndTenantWithoutRolesNorPermissionsForAUserWithoutRolesInTheDatabase() throws Exception {
        UUID tenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);

        mvc.perform(get("/api/me").with(JwtDiTest.user(tenant, "viewer", "offline_access")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("mario.rossi"))
                .andExpect(jsonPath("$.name").value("Mario Rossi"))
                .andExpect(jsonPath("$.tenant.id").value(tenant.toString()))
                .andExpect(jsonPath("$.tenant.kind").value("customer"))
                // Ruoli e permessi vengono solo dal database (PermessiDaDatabaseApiTest): il claim non conta.
                .andExpect(jsonPath("$.roles.length()").value(0))
                .andExpect(jsonPath("$.permissions.length()").value(0));
    }

    @Test
    void unknownTenantHasNullTenantInfo() throws Exception {
        mvc.perform(get("/api/me").with(JwtDiTest.user(UUID.randomUUID(), "operator")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tenant").doesNotExist());
    }

    @Test
    void catalogIsAvailableToAnyAuthenticatedUser() throws Exception {
        UUID tenant = DatiDiTest.createTenant(tx, tenants, licenses, "catalogo", Set.of(), 0);

        mvc.perform(get("/api/permissions/catalog").with(JwtDiTest.user(tenant, "viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code=='attachments:write')].implies[0]").value("attachments:read"))
                .andExpect(jsonPath("$[?(@.code=='maestranze-ore:view')].interfaceOnly").value(true));
        mvc.perform(get("/api/permissions/catalog")).andExpect(status().isUnauthorized());
    }
}
