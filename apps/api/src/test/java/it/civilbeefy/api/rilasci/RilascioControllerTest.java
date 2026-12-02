package it.civilbeefy.api.rilasci;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Optional;

import it.civilbeefy.api.accesso.SicurezzaProperties;
import it.civilbeefy.api.configurazione.CorsProperties;
import it.civilbeefy.api.configurazione.SicurezzaConfig;
import it.civilbeefy.api.tenant.AccessoTenantService;
import it.civilbeefy.api.tenant.TenantProperties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Il download dell'APK è pubblico (senza token), ma solo per un manifest valido. */
@WebMvcTest(RilascioController.class)
@Import(SicurezzaConfig.class)
@EnableConfigurationProperties({TenantProperties.class, SicurezzaProperties.class, CorsProperties.class})
class RilascioControllerTest {

    private static final Instant DATA = Instant.parse("2026-11-30T10:00:00Z");

    @Autowired
    MockMvc mvc;

    @MockitoBean
    JwtDecoder jwtDecoder;

    @MockitoBean
    AccessoTenantService tenantAccess;

    @MockitoBean
    ArchivioRilasci archivio;

    @Test
    void restituisceUrlFirmatoEMetadatiSenzaToken() throws Exception {
        when(archivio.manifestAndroid()).thenReturn(Optional.of(
                new RilascioAndroidDto.Manifest("0.1.0", "abc", DATA, "abc/civilbeefy.apk", 7_340_032, "cc".repeat(32))));
        when(archivio.url("android", "abc/civilbeefy.apk")).thenReturn(
                new ArchivioRilasci.UrlFirmato("https://s3.example/releases/android/abc/civilbeefy.apk?X-Amz-Signature=x", DATA));

        mvc.perform(get("/api/releases/android"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value("0.1.0"))
                .andExpect(jsonPath("$.file").value("civilbeefy.apk"))
                .andExpect(jsonPath("$.size").value(7_340_032))
                .andExpect(jsonPath("$.sha256").value("cc".repeat(32)))
                .andExpect(jsonPath("$.url").value(
                        "https://s3.example/releases/android/abc/civilbeefy.apk?X-Amz-Signature=x"));
    }

    @Test
    void senzaRilascioPubblicatoRispondeNotFound() throws Exception {
        when(archivio.manifestAndroid()).thenReturn(Optional.empty());

        mvc.perform(get("/api/releases/android")).andExpect(status().isNotFound());
    }

    @Test
    void ignoraUnManifestConUnNomeFileCheNonESoloUnApk() throws Exception {
        when(archivio.manifestAndroid()).thenReturn(Optional.of(
                new RilascioAndroidDto.Manifest("0.1.0", "abc", DATA, "../allegati/segreto.pdf", 1, "dd".repeat(32))));

        mvc.perform(get("/api/releases/android")).andExpect(status().isNotFound());
    }

    private static RilascioWindowsDto.Manifest manifestWindows(String setup, String msi) {
        return new RilascioWindowsDto.Manifest("0.1.0", "abc", DATA,
                new RilascioWindowsDto.Manifest.Voce(setup, 5_242_880, "aa".repeat(32)),
                new RilascioWindowsDto.Manifest.Voce(msi, 6_291_456, "bb".repeat(32)));
    }

    @Test
    void windowsRestituisceSetupEMsiConUrlFirmatiSenzaToken() throws Exception {
        when(archivio.manifestWindows()).thenReturn(Optional.of(
                manifestWindows("abc/civilbeefy-setup.exe", "abc/civilbeefy.msi")));
        when(archivio.url("windows", "abc/civilbeefy-setup.exe")).thenReturn(
                new ArchivioRilasci.UrlFirmato("https://s3.example/releases/windows/abc/civilbeefy-setup.exe?firma=x", DATA));
        when(archivio.url("windows", "abc/civilbeefy.msi")).thenReturn(
                new ArchivioRilasci.UrlFirmato("https://s3.example/releases/windows/abc/civilbeefy.msi?firma=x", DATA));

        mvc.perform(get("/api/releases/windows"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value("0.1.0"))
                .andExpect(jsonPath("$.setup.file").value("civilbeefy-setup.exe"))
                .andExpect(jsonPath("$.setup.size").value(5_242_880))
                .andExpect(jsonPath("$.setup.url").value(
                        "https://s3.example/releases/windows/abc/civilbeefy-setup.exe?firma=x"))
                .andExpect(jsonPath("$.msi.file").value("civilbeefy.msi"))
                .andExpect(jsonPath("$.msi.sha256").value("bb".repeat(32)));
    }

    @Test
    void windowsSenzaRilascioPubblicatoRispondeNotFound() throws Exception {
        when(archivio.manifestWindows()).thenReturn(Optional.empty());

        mvc.perform(get("/api/releases/windows")).andExpect(status().isNotFound());
    }

    @Test
    void windowsIgnoraUnManifestConNomiFileNonValidi() throws Exception {
        when(archivio.manifestWindows()).thenReturn(Optional.of(
                manifestWindows("abc/civilbeefy-setup.exe", "../allegati/segreto.msi")));

        mvc.perform(get("/api/releases/windows")).andExpect(status().isNotFound());
    }
}
