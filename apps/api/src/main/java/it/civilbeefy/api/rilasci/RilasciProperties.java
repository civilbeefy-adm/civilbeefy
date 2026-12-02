package it.civilbeefy.api.rilasci;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configurazione dell'archivio dei pacchetti dell'app (ADR 0024). Endpoint, regione e chiavi sono
 * quelle degli allegati (stesso account S3); cambia solo il bucket. Con {@code s3.bucket} vuoto la
 * funzione è spenta: l'endpoint risponde 404 e la pagina mostra l'app Android come non disponibile.
 */
@ConfigurationProperties("civil-beefy.releases")
public record RilasciProperties(S3 s3, Duration presignedUrlDuration) {

    public record S3(String endpoint, String region, String bucket, String accessKey, String secretKey,
                     boolean forcePathStyle) {

        public boolean configurato() {
            return bucket != null && !bucket.isBlank();
        }
    }
}
