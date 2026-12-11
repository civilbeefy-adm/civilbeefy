package it.civilbeefy.api.allegati;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Byte degli allegati di un record, per le elaborazioni del server (lettura dei DDT con l'IA, ADR 0044). Solo i file
 * confermati (con l'impronta), dell'azienda corrente, dal più vecchio, fino a un totale massimo: chi chiama verifica i
 * permessi sul record.
 */
@Service
public class FileAllegatiService {

    /** Un file con il suo tipo. */
    public record FileAllegato(String mimeType, byte[] data) {
    }

    private final AllegatoRepository allegati;
    private final ArchivioAllegati archivio;
    private final Clock clock;

    public FileAllegatiService(AllegatoRepository allegati, ArchivioAllegati archivio, Clock clock) {
        this.allegati = allegati;
        this.archivio = archivio;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<FileAllegato> file(String entityType, UUID entityId, long massimoByte) {
        UUID tenantId = ContestoTenant.require();
        List<Allegato> lista = new ArrayList<>(allegati
                .findByTenantIdAndEntityTypeAndEntityIdAndDeletedAtIsNullAndSha256IsNotNullOrderByCreatedAtDesc(
                        tenantId, entityType, entityId));
        Collections.reverse(lista);
        List<FileAllegato> file = new ArrayList<>();
        long totale = 0;
        for (Allegato a : lista) {
            if (totale + a.getSizeBytes() > massimoByte) {
                break;
            }
            totale += a.getSizeBytes();
            file.add(new FileAllegato(a.getMimeType(), archivio.leggi(a.getStorageKey())));
        }
        return file;
    }

    /**
     * Cancellazione logica di tutti gli allegati di alcuni record (es. l'audio dei racconti alla chiusura del
     * rapportino, ADR 0047), anche di quelli ancora in caricamento. Chi chiama verifica i permessi sui record;
     * l'oggetto nell'archivio lo toglie il processo di pulizia (ADR 0016).
     */
    @Transactional
    public int cancella(String entityType, Collection<UUID> entityIds, String userId) {
        if (entityIds.isEmpty()) {
            return 0;
        }
        List<Allegato> lista = allegati.findByTenantIdAndEntityTypeAndEntityIdInAndDeletedAtIsNull(
                ContestoTenant.require(), entityType, entityIds);
        Instant at = clock.instant();
        lista.forEach(a -> a.markDeleted(userId, at));
        allegati.flush();
        return lista.size();
    }
}
