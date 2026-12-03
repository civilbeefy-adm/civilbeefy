package it.civilbeefy.api.allegati;

import java.util.UUID;

/**
 * Cancellazione dei file di un'azienda dall'archivio compatibile S3 (eliminazione definitiva
 * dell'azienda dalla console, ADR 0031). È l'unico punto in cui il backend scrive sull'archivio:
 * gli allegati normali passano da URL firmati (ADR 0016) e i byte non attraversano mai l'API.
 */
public interface ArchivioAllegati {

    /** Cancella tutti gli oggetti con prefisso {@code <tenantId>/}. Idempotente. */
    void eliminaTutti(UUID tenantId);
}
