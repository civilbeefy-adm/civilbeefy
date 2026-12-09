package it.civilbeefy.api.allegati;

import java.util.ArrayList;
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

    public FileAllegatiService(AllegatoRepository allegati, ArchivioAllegati archivio) {
        this.allegati = allegati;
        this.archivio = archivio;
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
}
