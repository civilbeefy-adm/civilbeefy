package it.civilbeefy.api.allegati;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.Delete;
import software.amazon.awssdk.services.s3.model.DeleteObjectsRequest;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Request;
import software.amazon.awssdk.services.s3.model.ObjectIdentifier;
import software.amazon.awssdk.services.s3.model.S3Object;

/** {@link ArchivioAllegati} su S3: il client si crea al primo uso, non all'avvio. */
@Component
class ArchivioAllegatiS3 implements ArchivioAllegati {

    private final AllegatiProperties properties;
    private volatile S3Client client;

    ArchivioAllegatiS3(AllegatiProperties properties) {
        this.properties = properties;
    }

    @Override
    public void eliminaTutti(UUID tenantId) {
        String bucket = properties.s3().bucket();
        var pages = client().listObjectsV2Paginator(
                ListObjectsV2Request.builder().bucket(bucket).prefix(tenantId + "/").build());
        for (var page : pages) {
            List<ObjectIdentifier> keys = page.contents().stream()
                    .map(S3Object::key).map(k -> ObjectIdentifier.builder().key(k).build()).toList();
            if (!keys.isEmpty()) {
                var result = client().deleteObjects(DeleteObjectsRequest.builder().bucket(bucket)
                        .delete(Delete.builder().objects(keys).quiet(true).build()).build());
                // DeleteObjects risponde 200 anche se alcune chiavi falliscono: non si può dare l'azienda per cancellata.
                if (result.hasErrors() && !result.errors().isEmpty()) {
                    var first = result.errors().get(0);
                    throw new IllegalStateException("Cancellazione dei file non riuscita (" + result.errors().size()
                            + " oggetti, es. " + first.code() + "): controlla i permessi s3:ListBucket e s3:DeleteObject");
                }
            }
        }
    }

    @Override
    public byte[] leggi(String chiave) {
        return client().getObjectAsBytes(software.amazon.awssdk.services.s3.model.GetObjectRequest.builder()
                .bucket(properties.s3().bucket()).key(chiave).build()).asByteArray();
    }

    private S3Client client() {
        S3Client c = client;
        if (c == null) {
            synchronized (this) {
                if (client == null) {
                    AllegatiProperties.S3 s3 = properties.s3();
                    var builder = S3Client.builder()
                            .region(Region.of(s3.region()))
                            .credentialsProvider(StaticCredentialsProvider.create(
                                    AwsBasicCredentials.create(s3.accessKey(), s3.secretKey())))
                            .serviceConfiguration(S3Configuration.builder()
                                    .pathStyleAccessEnabled(s3.forcePathStyle()).build());
                    if (s3.endpoint() != null && !s3.endpoint().isBlank()) {
                        builder.endpointOverride(URI.create(s3.endpoint()));
                    }
                    client = builder.build();
                }
                c = client;
            }
        }
        return c;
    }
}
