package it.civilbeefy.api.contratti;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.ChecksumMode;
import software.amazon.awssdk.services.s3.model.Delete;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.DeleteObjectsRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Request;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.ObjectIdentifier;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.model.S3Object;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

/**
 * {@link ArchivioContratti} su S3. Client e firma si creano al primo uso con le chiavi dedicate
 * {@code S3_AMMINISTRAZIONE_*}: non sono bean, perché il {@link S3Presigner} degli allegati è già
 * iniettato per tipo e non va confuso con questo. L'integrità si garantisce con la firma del
 * {@code Content-Length} e del checksum SHA-256: S3 rifiuta un corpo diverso e restituisce il
 * checksum alla verifica, senza che i byte passino dall'API.
 */
@Component
class ArchivioContrattiS3 implements ArchivioContratti {

    private final ContrattiProperties properties;
    private volatile S3Client client;
    private volatile S3Presigner presigner;

    ArchivioContrattiS3(ContrattiProperties properties) {
        this.properties = properties;
    }

    @Override
    public boolean configurato() {
        return properties.s3().configurato();
    }

    @Override
    public UrlFirmato urlCaricamento(String chiave, long dimensione, String sha256) {
        PutObjectRequest put = PutObjectRequest.builder().bucket(bucket()).key(chiave)
                .contentLength(dimensione).checksumSHA256(base64(sha256)).build();
        var presigned = presigner().presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(properties.presignedUrlDuration()).putObjectRequest(put).build());
        Map<String, String> intestazioni = new LinkedHashMap<>();
        presigned.signedHeaders().forEach((nome, valori) -> {
            // host e content-length li imposta il browser stesso, uguali a quelli firmati.
            if (!nome.equalsIgnoreCase("host") && !nome.equalsIgnoreCase("content-length")) {
                intestazioni.put(nome, String.join(",", valori));
            }
        });
        return new UrlFirmato(presigned.url().toString(), intestazioni, presigned.expiration());
    }

    @Override
    public UrlFirmato urlScaricamento(String chiave, String nomeFile) {
        GetObjectRequest get = GetObjectRequest.builder().bucket(bucket()).key(chiave)
                .responseContentType("application/octet-stream")
                .responseContentDisposition("attachment; filename*=UTF-8''"
                        + URLEncoder.encode(nomeFile, StandardCharsets.UTF_8).replace("+", "%20"))
                .build();
        var presigned = presigner().presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(properties.presignedUrlDuration()).getObjectRequest(get).build());
        return new UrlFirmato(presigned.url().toString(), Map.of(), presigned.expiration());
    }

    @Override
    public Optional<Oggetto> verifica(String chiave) {
        try {
            var head = client().headObject(HeadObjectRequest.builder().bucket(bucket()).key(chiave)
                    .checksumMode(ChecksumMode.ENABLED).build());
            String checksum = head.checksumSHA256();
            String hex = checksum == null ? "" : HexFormat.of().formatHex(Base64.getDecoder().decode(checksum));
            return Optional.of(new Oggetto(head.contentLength(), hex));
        } catch (NoSuchKeyException e) {
            return Optional.empty();
        } catch (S3Exception e) {
            // Senza s3:ListBucket un oggetto mancante risponde 403 invece di 404.
            if (e.statusCode() == 404 || e.statusCode() == 403) {
                return Optional.empty();
            }
            throw e;
        }
    }

    @Override
    public void elimina(String chiave) {
        client().deleteObject(DeleteObjectRequest.builder().bucket(bucket()).key(chiave).build());
    }

    @Override
    public void eliminaTutti(UUID tenantId) {
        var pages = client().listObjectsV2Paginator(
                ListObjectsV2Request.builder().bucket(bucket()).prefix(ArchivioContratti.prefisso(tenantId)).build());
        for (var page : pages) {
            List<ObjectIdentifier> keys = page.contents().stream()
                    .map(S3Object::key).map(k -> ObjectIdentifier.builder().key(k).build()).toList();
            if (!keys.isEmpty()) {
                var result = client().deleteObjects(DeleteObjectsRequest.builder().bucket(bucket())
                        .delete(Delete.builder().objects(keys).quiet(true).build()).build());
                // DeleteObjects risponde 200 anche se alcune chiavi falliscono: non si può dare l'azienda per cancellata.
                if (result.hasErrors() && !result.errors().isEmpty()) {
                    var first = result.errors().get(0);
                    throw new IllegalStateException("Cancellazione dei contratti non riuscita ("
                            + result.errors().size() + " oggetti, es. " + first.code()
                            + "): controlla i permessi s3:ListBucket e s3:DeleteObject del bucket amministrazione");
                }
            }
        }
    }

    private String bucket() {
        if (!configurato()) {
            throw new IllegalStateException("Archivio dei contratti non configurato (S3_AMMINISTRAZIONE_*)");
        }
        return properties.s3().bucket();
    }

    private static String base64(String sha256Hex) {
        return Base64.getEncoder().encodeToString(HexFormat.of().parseHex(sha256Hex));
    }

    private S3Client client() {
        S3Client c = client;
        if (c == null) {
            synchronized (this) {
                if (client == null) {
                    var builder = S3Client.builder().region(region()).credentialsProvider(credenziali())
                            .serviceConfiguration(configurazione());
                    if (endpoint() != null) {
                        builder.endpointOverride(endpoint());
                    }
                    client = builder.build();
                }
                c = client;
            }
        }
        return c;
    }

    private S3Presigner presigner() {
        S3Presigner p = presigner;
        if (p == null) {
            synchronized (this) {
                if (presigner == null) {
                    var builder = S3Presigner.builder().region(region()).credentialsProvider(credenziali())
                            .serviceConfiguration(configurazione());
                    if (endpoint() != null) {
                        builder.endpointOverride(endpoint());
                    }
                    presigner = builder.build();
                }
                p = presigner;
            }
        }
        return p;
    }

    private Region region() {
        return Region.of(properties.s3().region());
    }

    private StaticCredentialsProvider credenziali() {
        return StaticCredentialsProvider.create(
                AwsBasicCredentials.create(properties.s3().accessKey(), properties.s3().secretKey()));
    }

    private S3Configuration configurazione() {
        return S3Configuration.builder().pathStyleAccessEnabled(properties.s3().forcePathStyle()).build();
    }

    private URI endpoint() {
        String e = properties.s3().endpoint();
        return e == null || e.isBlank() ? null : URI.create(e);
    }
}
