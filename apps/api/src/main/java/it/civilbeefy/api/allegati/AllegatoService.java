package it.civilbeefy.api.allegati;

import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedGetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

/**
 * Allegati (ADR 0016). I byte non passano mai da qui: questo servizio controlla il permesso
 * generico, il permesso dell'entità a cui l'allegato è appeso e il tenant, poi emette un URL
 * firmato di breve durata. Non c'è un controllo di {@code AbilitazioniService}: oggi nessuna
 * entità di dominio è una funzionalità di piano a
 * pagamento — l'unica che lo è resta l'assistente AI (vedi {@code licensing/Funzionalita}).
 *
 * <p>Flusso in due passi (ADR 0016 punto 8, pensato per l'uso offline):
 * <ol>
 *   <li>{@link #createUploadUrl}: valida tipo/dimensione, crea la riga "in caricamento"
 *       ({@code sha256} NULL, non ancora visibile in nessun elenco) ed emette l'URL {@code PUT}
 *       firmato per la chiave di quella riga. Fissare la riga qui, non alla conferma, è ciò che
 *       lega i due passi: la conferma non ha più una copia propria di entità/tipo/dimensione da
 *       cui potrebbe discostarsi.</li>
 *   <li>Il client carica i byte direttamente sull'archivio con quell'URL.</li>
 *   <li>{@link #confirm}: valorizza {@code sha256}. Idempotente, per il reinvio dalla outbox.</li>
 * </ol>
 */
@Service
public class AllegatoService {

    private final AllegatoRepository attachments;
    private final AllegatiProperties properties;
    private final S3Presigner presigner;
    private final Clock clock;
    private final ApplicationEventPublisher events;

    public AllegatoService(AllegatoRepository attachments, AllegatiProperties properties,
                              S3Presigner presigner, Clock clock, ApplicationEventPublisher events) {
        this.attachments = attachments;
        this.properties = properties;
        this.presigner = presigner;
        this.clock = clock;
        this.events = events;
    }

    /** Allegati confermati e attivi di un record ("gli allegati di questo record"), più recenti prima. */
    @Transactional(readOnly = true)
    public List<AllegatoDto> list(String entityType, UUID entityId) {
        requireEntityPermission(entityType, entityId, false);
        return attachments
                .findByTenantIdAndEntityTypeAndEntityIdAndDeletedAtIsNullAndSha256IsNotNullOrderByCreatedAtDesc(
                        ContestoTenant.require(), entityType, entityId)
                .stream()
                .map(AllegatoDto::from)
                .toList();
    }

    /**
     * Crea la riga "in caricamento" ed emette l'URL firmato di caricamento. Tipo MIME e dimensione
     * si validano solo alla prima richiesta (ADR 0016 punto 7: il tipo dichiarato dal client non è
     * attendibile da solo) — un reinvio con lo stesso id e gli stessi dati riusa la riga già creata
     * (già validata), stessa chiave e stesso URL; con dati diversi è un errore, non un allegato
     * diverso sotto lo stesso id.
     */
    @Transactional
    public AllegatoDto.RispostaUrlCaricamento createUploadUrl(AllegatoDto.RichiestaUrlCaricamento request, String userId) {
        requireEntityPermission(request.entityType(), request.entityId(), true);
        UUID tenantId = ContestoTenant.require();

        Allegato attachment = attachments.findByIdAndTenantId(request.id(), tenantId)
                .map(existing -> requireSameUpload(existing, request))
                .orElseGet(() -> {
                    validate(request.mimeType(), request.sizeBytes());
                    return attachments.save(new Allegato(request.id(), tenantId, request.entityType(),
                            request.entityId(), request.filename().trim(), request.mimeType(), request.sizeBytes(),
                            null, storageKey(tenantId, request.entityType(), request.entityId(), request.id()),
                            userId));
                });
        attachments.flush();

        PresignedPutObjectRequest presigned = presigner.presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(properties.presignedUrlDuration())
                .putObjectRequest(PutObjectRequest.builder()
                        .bucket(properties.s3().bucket())
                        .key(attachment.getStorageKey())
                        .contentType(attachment.getMimeType())
                        .contentLength(attachment.getSizeBytes())
                        .build())
                .build());
        return new AllegatoDto.RispostaUrlCaricamento(presigned.url().toString(), presigned.expiration());
    }

    /**
     * Valorizza {@code sha256} dopo il caricamento. Idempotente: un reinvio dalla outbox con lo
     * stesso id non fa nulla se è già confermato — una volta confermato, un allegato non si
     * modifica più (solo cancellazione logica). Richiede una riga già creata da
     * {@link #createUploadUrl}: senza una richiesta di URL di caricamento prima, non c'è nulla da
     * confermare.
     */
    @Transactional
    public AllegatoDto confirm(UUID id, AllegatoDto.Conferma input, String userId) {
        Allegato attachment = attachments.findByIdAndTenantId(id, ContestoTenant.require())
                .filter(a -> !a.isDeleted())
                .orElseThrow(AllegatoNonTrovatoException::new);
        requireEntityPermission(attachment.getEntityType(), attachment.getEntityId(), true);
        attachment.confirm(input.sha256(), userId, clock.instant());
        attachments.flush();
        events.publishEvent(new AllegatoConfermato(attachment.getTenantId(), attachment.getEntityType(),
                attachment.getEntityId(), userId));
        return AllegatoDto.from(attachment);
    }

    /** URL firmato di scarico: 404 se l'allegato non esiste, non è confermato, è cancellato o è di un altro tenant. */
    @Transactional(readOnly = true)
    public AllegatoDto.RispostaUrlScaricamento createDownloadUrl(UUID id) {
        Allegato attachment = attachments.findByIdAndTenantId(id, ContestoTenant.require())
                .filter(a -> !a.isDeleted() && !a.isPending())
                .orElseThrow(AllegatoNonTrovatoException::new);
        requireEntityPermission(attachment.getEntityType(), attachment.getEntityId(), false);

        PresignedGetObjectRequest presigned = presigner.presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(properties.presignedUrlDuration())
                .getObjectRequest(GetObjectRequest.builder()
                        .bucket(properties.s3().bucket())
                        .key(attachment.getStorageKey())
                        .build())
                .build());
        return new AllegatoDto.RispostaUrlScaricamento(presigned.url().toString(), presigned.expiration());
    }

    /**
     * Cancellazione logica, idempotente: come le altre entità. Non rimuove l'oggetto
     * dall'archivio (ADR 0016, "punti noti ancora aperti": un processo a parte se ne occuperà).
     */
    @Transactional
    public void delete(UUID id, String userId) {
        attachments.findByIdAndTenantId(id, ContestoTenant.require()).ifPresent(attachment -> {
            requireEntityPermission(attachment.getEntityType(), attachment.getEntityId(), true);
            attachment.markDeleted(userId, clock.instant());
        });
        attachments.flush();
    }

    private void validate(String mimeType, long sizeBytes) {
        if (properties.allowedMimeTypes().stream().noneMatch(allowed -> allowed.equalsIgnoreCase(mimeType))) {
            throw new AllegatoNonValidoException(
                    "Tipo di file non ammesso: " + mimeType.toLowerCase(Locale.ROOT));
        }
        if (sizeBytes > properties.maxSizeBytes()) {
            throw new AllegatoNonValidoException(
                    "File troppo grande: il massimo è " + properties.maxSizeBytes() + " byte");
        }
    }

    /**
     * I campi di {@link AllegatoDto.RichiestaUrlCaricamento} che contano per la chiave nell'archivio e
     * per la firma dell'URL (non il nome del file, puramente descrittivo): un reinvio di
     * {@link #createUploadUrl} con lo stesso id deve avere la stessa chiave, altrimenti l'id non
     * identifica più un solo caricamento.
     */
    private record ChiaveCaricamento(String entityType, UUID entityId, String mimeType, long sizeBytes) {
        static ChiaveCaricamento of(Allegato a) {
            return new ChiaveCaricamento(a.getEntityType(), a.getEntityId(), a.getMimeType().toLowerCase(Locale.ROOT),
                    a.getSizeBytes());
        }

        static ChiaveCaricamento of(AllegatoDto.RichiestaUrlCaricamento r) {
            return new ChiaveCaricamento(r.entityType(), r.entityId(), r.mimeType().toLowerCase(Locale.ROOT), r.sizeBytes());
        }
    }

    private static Allegato requireSameUpload(Allegato existing, AllegatoDto.RichiestaUrlCaricamento request) {
        if (existing.isDeleted()) {
            throw new AllegatoNonValidoException("Id già usato da un allegato cancellato");
        }
        if (!ChiaveCaricamento.of(existing).equals(ChiaveCaricamento.of(request))) {
            throw new AllegatoNonValidoException("Id già usato per un caricamento con dati diversi");
        }
        return existing;
    }

    /**
     * Niente {@code attachments:read/write}: quello l'ha già controllato {@code @PreAuthorize} sul
     * controller. Qui si controlla solo il permesso dell'entità collegata, letto direttamente
     * dall'{@link Authentication} corrente (come {@code SincronizzazioneController.grantedAuthorityCodes()}),
     * più il controllo di riga che il modulo dell'entità può registrare (es. le ore: ognuno vede le sue).
     */
    private static void requireEntityPermission(String entityType, UUID entityId, boolean scrittura) {
        PermessiEntita permissions = PermessiEntitaDominio.of(entityType);
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        boolean granted = permissions != null && authentication != null && permissions.consente(entityId,
                authentication.getName(), authentication.getAuthorities().stream()
                        .map(GrantedAuthority::getAuthority).collect(Collectors.toSet()), scrittura);
        if (!granted) {
            throw new AccessDeniedException("Permesso mancante per l'entità: " + entityType);
        }
    }

    /** Struttura della chiave nell'archivio (ADR 0016 punto 5): il tenant è il primo segmento. */
    private static String storageKey(UUID tenantId, String entityType, UUID entityId, UUID attachmentId) {
        return tenantId + "/" + entityType + "/" + entityId + "/" + attachmentId;
    }
}
