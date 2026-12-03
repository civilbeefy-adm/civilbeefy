package it.civilbeefy.api.contratti;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configurazione dell'archivio dei documenti amministrativi (ADR 0032). Endpoint, regione e
 * path-style sono quelli delle altre {@code S3_*} (stesso account); bucket e chiavi sono dedicati e
 * valide solo per quel bucket. Con {@code s3.bucket} vuoto la funzione è spenta (503 sugli endpoint).
 */
@ConfigurationProperties("civil-beefy.contracts")
public record ContrattiProperties(S3 s3, long maxSizeBytes, Duration presignedUrlDuration) {

    public record S3(String endpoint, String region, String bucket, String accessKey, String secretKey,
                     boolean forcePathStyle) {

        public boolean configurato() {
            return bucket != null && !bucket.isBlank() && accessKey != null && !accessKey.isBlank()
                    && secretKey != null && !secretKey.isBlank();
        }
    }
}
