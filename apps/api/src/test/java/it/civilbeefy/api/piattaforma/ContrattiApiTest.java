package it.civilbeefy.api.piattaforma;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.contratti.ArchivioContratti.Oggetto;
import it.civilbeefy.api.contratti.ArchivioContratti.UrlFirmato;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaApiTest.IdentitaFinta;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Contratti delle aziende (voce 1.3): RLS riservata alla piattaforma, accesso solo agli amministratori,
 * caricamento in due passi con verifica di dimensione e SHA-256, URL firmati, registro. L'archivio S3 è
 * simulato: la firma vera e il comportamento di S3 non sono in questo contratto.
 */
@AutoConfigureMockMvc
@Import(PiattaformaApiTest.IdentitaFintaConfig.class)
class ContrattiApiTest extends TestIntegrazioneBase {

    static final String SHA = "a".repeat(64);

    @Autowired MockMvc mvc;
    @Autowired PiattaformaProperties properties;
    @Autowired IdentitaFinta identity;
    @Autowired TransactionTemplate tx;
    @Autowired TenantRepository tenants;
    @Autowired LicenzaRepository licenses;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean ArchivioAllegati archivioAllegati;
    @MockitoBean ArchivioContratti archivio;

    @BeforeEach
    void setUp() {
        identity.users.clear();
        identity.roles.clear();
        reset(archivio);
        when(archivio.configurato()).thenReturn(true);
        when(archivio.urlCaricamento(anyString(), anyLong(), anyString())).thenReturn(
                new UrlFirmato("https://s3.example/put?sig=SEGRETO", Map.of("x-amz-checksum-sha256", "xx"), Instant.now()));
        when(archivio.urlScaricamento(anyString(), anyString())).thenReturn(
                new UrlFirmato("https://s3.example/get?sig=SEGRETO", Map.of(), Instant.now()));
    }

    JwtRequestPostProcessor admin() {
        return jwt().jwt(j -> j.issuer(PiattaformaApiTest.ISSUER).subject("adm-1").claim("name", "Ada Admin")
                        .claim("roles", List.of("platform-admin")))
                .authorities(PiattaformaSicurezzaConfig.authorities(properties.jwt()));
    }

    UUID newCompany() throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(post("/api/platform/tenants").with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(PiattaformaApiTest.newTenantJson(id, "ct-" + id.toString().substring(0, 8), 3)))
                .andExpect(status().isCreated());
        return id;
    }

    static String contractJson(String title, String signed, String starts, String ends) {
        return """
                {"title":"%s","signedOn":%s,"startsOn":%s,"endsOn":%s,"notes":"note"}
                """.formatted(title, q(signed), q(starts), q(ends));
    }

    static String q(String s) {
        return s == null ? "null" : "\"" + s + "\"";
    }

    static String fileJson(long size, String sha) {
        return """
                {"fileName":"..\\\\cartella/Contratto firmato.pdf","mimeType":"text/html","sizeBytes":%d,"sha256":"%s"}
                """.formatted(size, sha);
    }

    UUID createContract(UUID tenant) throws Exception {
        UUID cid = UUID.randomUUID();
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", tenant, cid).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(contractJson("Contratto base", "2026-01-10", "2026-02-01", null)))
                .andExpect(status().isOk());
        return cid;
    }

    long countAsPlatform(String sql, Object... args) {
        return ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(sql, Long.class, args));
    }

    String url(UUID t, UUID c, UUID f, String suffix) {
        return "/api/platform/tenants/" + t + "/contracts/" + c + "/files/" + f + suffix;
    }

    @Test
    void aCompanyDoesNotSeeTheContractTables() throws Exception {
        UUID id = newCompany();
        createContract(id);
        assertThat(countAsPlatform("select count(*) from tenant_contracts where tenant_id = ?", id)).isEqualTo(1);
        UUID other = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID tenant : List.of(id, other)) {
            for (String table : List.of("tenant_contracts", "tenant_contract_files")) {
                Long n = ContestoTenant.callAs(tenant, () -> jdbc.queryForObject("select count(*) from " + table, Long.class));
                assertThat(n).as(table).isZero();
            }
        }
    }

    @Test
    void onlyAPlatformAdministratorReachesTheEndpoints() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID fid = UUID.randomUUID();
        UUID employeeTenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (var req : List.of(
                get("/api/platform/tenants/{t}/contracts", id),
                put("/api/platform/tenants/{t}/contracts/{c}", id, cid).contentType(MediaType.APPLICATION_JSON)
                        .content(contractJson("X", null, null, null)),
                get("/api/platform/tenants/{t}/contracts/{c}/files", id, cid),
                post(url(id, cid, fid, "/upload-url")).contentType(MediaType.APPLICATION_JSON).content(fileJson(10, SHA)),
                put(url(id, cid, fid, "")).contentType(MediaType.APPLICATION_JSON).content(fileJson(10, SHA)),
                get(url(id, cid, fid, "/download-url")))) {
            mvc.perform(req).andExpect(status().isUnauthorized());
        }
        // Token di un dipendente (anche amministratore dell'azienda): rifiutato.
        mvc.perform(get("/api/platform/tenants/{t}/contracts", id).with(JwtDiTest.user(employeeTenant, "admin")))
                .andExpect(status().isForbidden());
        mvc.perform(get(url(id, cid, fid, "/download-url")).with(JwtDiTest.user(id, "admin")))
                .andExpect(status().isForbidden());
    }

    @Test
    void contractsAreUpsertedIdempotentlyAndDatesAreValidated() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        // Stesso id: aggiorna, non duplica.
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", id, cid).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(contractJson("Contratto base (rinnovo)", "2026-01-10", "2026-02-01", "2027-01-31")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Contratto base (rinnovo)"))
                .andExpect(jsonPath("$.endsOn").value("2027-01-31")).andExpect(jsonPath("$.currentFile").isEmpty());
        assertThat(countAsPlatform("select count(*) from tenant_contracts where tenant_id = ?", id)).isEqualTo(1);
        mvc.perform(get("/api/platform/tenants/{t}/contracts", id).with(admin()))
                .andExpect(jsonPath("$.length()").value(1));
        // La scadenza non precede la decorrenza.
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", id, UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(contractJson("Errato", null, "2026-05-01", "2026-04-30")))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", id, UUID.randomUUID()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(contractJson(" ", null, null, null)))
                .andExpect(status().isBadRequest());
        // Un contratto non si legge né si modifica attraverso un'altra azienda.
        UUID other = newCompany();
        mvc.perform(put("/api/platform/tenants/{t}/contracts/{c}", other, cid).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(contractJson("Furto", null, null, null)))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/platform/tenants/{t}/contracts/{c}/files", other, cid).with(admin()))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/platform/tenants/{t}/contracts", UUID.randomUUID()).with(admin()))
                .andExpect(status().isNotFound());
    }

    @Test
    void uploadIsTwoStepsWithVerificationAndTheConfirmationIsIdempotent() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID fid = UUID.randomUUID();
        String key = ArchivioContratti.chiave(id, cid, fid);

        // Passo 1: URL firmato con dimensione e SHA-256; nulla viene registrato.
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(fileJson(1234, SHA.toUpperCase())))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.url").exists()).andExpect(jsonPath("$.headers").exists());
        verify(archivio).urlCaricamento(key, 1234, SHA);
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isZero();

        // Conferma senza oggetto su S3: rifiutata.
        when(archivio.verifica(key)).thenReturn(Optional.empty());
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1234, SHA))).andExpect(status().isBadRequest());

        // Dimensione o SHA-256 diversi: rifiutata e l'oggetto è scartato.
        when(archivio.verifica(key)).thenReturn(Optional.of(new Oggetto(999, SHA)));
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1234, SHA))).andExpect(status().isBadRequest());
        when(archivio.verifica(key)).thenReturn(Optional.of(new Oggetto(1234, "b".repeat(64))));
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1234, SHA))).andExpect(status().isBadRequest());
        verify(archivio, org.mockito.Mockito.times(2)).elimina(key);
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isZero();

        // Conferma valida: nome ripulito, tipo dichiarato solo informativo.
        when(archivio.verifica(key)).thenReturn(Optional.of(new Oggetto(1234, SHA)));
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(fileJson(1234, SHA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.fileName").value("Contratto firmato.pdf"))
                .andExpect(jsonPath("$.uploadedByName").value("Ada Admin"));
        // Ripetuta: stessa risposta, una sola riga, nessuna nuova verifica su S3.
        reset(archivio);
        when(archivio.configurato()).thenReturn(true);
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1234, SHA))).andExpect(status().isOk());
        verify(archivio, never()).verifica(anyString());
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isEqualTo(1);
        assertThat(countAsPlatform("select count(*) from platform_audit where tenant_id = ? and action = 'contract.file.upload'", id))
                .isEqualTo(1);
        // Stessa versione con altri dati: conflitto; URL di caricamento per una versione già registrata: conflitto.
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1235, SHA))).andExpect(status().isConflict());
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(1234, SHA))).andExpect(status().isConflict());
    }

    @Test
    void sizeLimitAndFormatsAreEnforcedBeforeSigning() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID fid = UUID.randomUUID();
        long limit = 50L * 1024 * 1024;
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(limit + 1, SHA))).andExpect(status().isBadRequest());
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(0, SHA))).andExpect(status().isBadRequest());
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(10, "zz"))).andExpect(status().isBadRequest());
        mvc.perform(post(url(id, cid, fid, "/upload-url")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(limit, SHA))).andExpect(status().isOk());
        verify(archivio, org.mockito.Mockito.times(1)).urlCaricamento(anyString(), anyLong(), anyString());
    }

    @Test
    void versionsAreKeptAndTheCurrentOneIsTheLatest() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID v1 = UUID.randomUUID();
        UUID v2 = UUID.randomUUID();
        String sha2 = "c".repeat(64);
        for (var v : List.of(Map.entry(v1, SHA), Map.entry(v2, sha2))) {
            when(archivio.verifica(ArchivioContratti.chiave(id, cid, v.getKey())))
                    .thenReturn(Optional.of(new Oggetto(100, v.getValue())));
            mvc.perform(put(url(id, cid, v.getKey(), "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                    .content(fileJson(100, v.getValue()))).andExpect(status().isOk());
        }
        mvc.perform(get("/api/platform/tenants/{t}/contracts", id).with(admin()))
                .andExpect(jsonPath("$[0].fileVersions").value(2))
                .andExpect(jsonPath("$[0].currentFile.id").value(v2.toString()));
        mvc.perform(get("/api/platform/tenants/{t}/contracts/{c}/files", id, cid).with(admin()))
                .andExpect(jsonPath("$.length()").value(2)).andExpect(jsonPath("$[0].id").value(v2.toString()))
                .andExpect(jsonPath("$[1].id").value(v1.toString()));
        // Nessuna cancellazione di contratti o versioni dalla console.
        mvc.perform(delete("/api/platform/tenants/{t}/contracts/{c}", id, cid).with(admin()))
                .andExpect(status().is4xxClientError());
        mvc.perform(delete(url(id, cid, v1, "")).with(admin())).andExpect(status().is4xxClientError());
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isEqualTo(2);
    }

    @Test
    void downloadUrlIsIssuedOnlyForTheCompanysFileAndIsAudited() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID fid = UUID.randomUUID();
        when(archivio.verifica(ArchivioContratti.chiave(id, cid, fid))).thenReturn(Optional.of(new Oggetto(100, SHA)));
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(100, SHA))).andExpect(status().isOk());

        mvc.perform(get(url(id, cid, fid, "/download-url")).with(admin()))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.url").exists());
        verify(archivio).urlScaricamento(eq(ArchivioContratti.chiave(id, cid, fid)), eq("Contratto firmato.pdf"));
        // Un'altra azienda non scarica il file (404), e nulla viene firmato.
        UUID other = newCompany();
        mvc.perform(get(url(other, cid, fid, "/download-url")).with(admin())).andExpect(status().isNotFound());
        verify(archivio, org.mockito.Mockito.times(1)).urlScaricamento(any(), any());

        // Il registro dice chi e cosa, mai gli URL firmati.
        String details = ContestoWorker.callAs("platform-admin", () -> jdbc.queryForObject(
                "select string_agg(action || details::text, ' ') from platform_audit where tenant_id = ? and action like 'contract.%'",
                String.class, id));
        assertThat(details).contains("contract.create", "contract.file.upload", "contract.file.download")
                .doesNotContain("SEGRETO").doesNotContain("https://");
        assertThat(countAsPlatform("select count(*) from platform_audit where tenant_id = ? and actor_id = 'adm-1' and action = 'contract.file.download'", id))
                .isEqualTo(1);
    }

    @Test
    void withTheArchiveTurnedOffFileOperationsAnswer503() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        when(archivio.configurato()).thenReturn(false);
        mvc.perform(post(url(id, cid, UUID.randomUUID(), "/upload-url")).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(fileJson(10, SHA)))
                .andExpect(status().isServiceUnavailable());
    }

    @Test
    void permanentDeletionRemovesTheContractsFromS3AndTheDatabase() throws Exception {
        UUID id = newCompany();
        UUID cid = createContract(id);
        UUID fid = UUID.randomUUID();
        when(archivio.verifica(ArchivioContratti.chiave(id, cid, fid))).thenReturn(Optional.of(new Oggetto(100, SHA)));
        mvc.perform(put(url(id, cid, fid, "")).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(fileJson(100, SHA))).andExpect(status().isOk());
        String confirm = "{\"confirmName\":\"Rossi S.r.l.\"}";
        mvc.perform(put("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Rossi S.r.l.\",\"status\":\"archived\"}")).andExpect(status().isOk());
        // Archiviata: contratti e file si conservano.
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isEqualTo(1);

        // Se S3 fallisce, l'azienda resta com'è e l'operazione si può ripetere.
        org.mockito.Mockito.doThrow(new IllegalStateException("S3 non raggiungibile")).when(archivio).eliminaTutti(id);
        // L'errore non è gestito: MockMvc lo rilancia al posto del 500.
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> mvc.perform(
                        delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                                .content(confirm)))
                .hasRootCauseMessage("S3 non raggiungibile");
        assertThat(countAsPlatform("select count(*) from tenants where id = ?", id)).isEqualTo(1);
        assertThat(identity.users.get(id)).isNotEmpty();

        org.mockito.Mockito.doNothing().when(archivio).eliminaTutti(id);
        mvc.perform(delete("/api/platform/tenants/{id}", id).with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(confirm)).andExpect(status().isNoContent());
        verify(archivio, org.mockito.Mockito.times(2)).eliminaTutti(id);
        assertThat(countAsPlatform("select count(*) from tenant_contracts where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_contract_files where tenant_id = ?", id)).isZero();
        assertThat(countAsPlatform("select count(*) from tenant_deletions where tenant_id = ?", id)).isEqualTo(1);
    }
}
