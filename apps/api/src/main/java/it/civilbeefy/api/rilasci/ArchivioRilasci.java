package it.civilbeefy.api.rilasci;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;

/**
 * Accesso in sola lettura al bucket dei rilasci. Come per gli allegati (ADR 0016) l'API non scarica
 * i byte di APK e installer: firma un URL e li serve S3. Solo il manifest, pochi byte, lo legge l'API, con la
 * stessa firma: nessun {@code S3Client} e nessun secondo bean {@link S3Presigner}.
 */
@Component
public class ArchivioRilasci {

    private static final Logger log = LoggerFactory.getLogger(ArchivioRilasci.class);
    static final String ANDROID = "android";
    static final String WINDOWS = "windows";

    private final RilasciProperties properties;
    private final S3Presigner presigner;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final ObjectMapper json = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    public ArchivioRilasci(RilasciProperties properties) {
        this.properties = properties;
        RilasciProperties.S3 s3 = properties.s3();
        if (!s3.configurato()) {
            this.presigner = null;
            return;
        }
        S3Presigner.Builder builder = S3Presigner.builder()
                .region(Region.of(s3.region()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(s3.accessKey(), s3.secretKey())))
                .serviceConfiguration(S3Configuration.builder()
                        .pathStyleAccessEnabled(s3.forcePathStyle())
                        .build());
        if (s3.endpoint() != null && !s3.endpoint().isBlank()) {
            builder.endpointOverride(URI.create(s3.endpoint()));
        }
        this.presigner = builder.build();
    }

    /** Manifest dell'ultimo APK, o vuoto se non c'è (funzione spenta, nessun rilascio, S3 non raggiungibile). */
    public Optional<RilascioAndroidDto.Manifest> manifestAndroid() {
        return manifest(ANDROID, RilascioAndroidDto.Manifest.class);
    }

    /** Manifest degli ultimi installer Windows, o vuoto come per {@link #manifestAndroid()}. */
    public Optional<RilascioWindowsDto.Manifest> manifestWindows() {
        return manifest(WINDOWS, RilascioWindowsDto.Manifest.class);
    }

    private <T> Optional<T> manifest(String piattaforma, Class<T> tipo) {
        if (presigner == null) {
            return Optional.empty();
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(urlFirmato("releases/" + piattaforma + "/latest.json")))
                    .timeout(Duration.ofSeconds(5)).GET().build();
            HttpResponse<byte[]> response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) {
                if (response.statusCode() != 404) {
                    log.warn("Manifest {} non leggibile: HTTP {}", piattaforma, response.statusCode());
                }
                return Optional.empty();
            }
            return Optional.ofNullable(json.readValue(response.body(), tipo));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (Exception e) {
            log.warn("Manifest {} non leggibile: {}", piattaforma, e.toString());
            return Optional.empty();
        }
    }

    /** URL firmato per scaricare {@code file} (relativo a {@code releases/<piattaforma>/}), con la scadenza. */
    public UrlFirmato url(String piattaforma, String file) {
        String url = urlFirmato("releases/" + piattaforma + "/" + file);
        return new UrlFirmato(url, Instant.now().plus(properties.presignedUrlDuration()));
    }

    private String urlFirmato(String chiave) {
        return presigner.presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(properties.presignedUrlDuration())
                .getObjectRequest(GetObjectRequest.builder()
                        .bucket(properties.s3().bucket())
                        .key(chiave)
                        .build())
                .build()).url().toString();
    }

    public record UrlFirmato(String url, Instant scadenza) {
    }
}
