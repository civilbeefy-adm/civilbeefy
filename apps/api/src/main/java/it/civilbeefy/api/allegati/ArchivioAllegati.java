package it.civilbeefy.api.allegati;

import java.util.UUID;

/**
 * Cancellazione dei file di un'azienda dall'archivio compatibile S3 (eliminazione definitiva
 * dell'azienda dalla console, ADR 0031) e lettura dei byte per l'IA (ADR 0044). Gli allegati normali passano
 * da URL firmati (ADR 0016) e i byte non attraversano mai l'API verso i client.
 */
public interface ArchivioAllegati {

    /** Cancella tutti gli oggetti con prefisso {@code <tenantId>/}. Idempotente. */
    void eliminaTutti(UUID tenantId);

    /**
     * Byte di un oggetto, per le letture del server che li devono elaborare (lettura dei DDT con l'IA, ADR 0044).
     * Le pagine dell'app continuano a scaricare con gli URL firmati.
     */
    default byte[] leggi(String chiave) {
        throw new UnsupportedOperationException("Lettura dei file non disponibile");
    }
}
