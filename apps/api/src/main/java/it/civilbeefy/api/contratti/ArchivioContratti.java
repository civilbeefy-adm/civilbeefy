package it.civilbeefy.api.contratti;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Archivio dei file dei contratti: bucket S3 dedicato all'amministrazione (ADR 0032). I byte non
 * passano mai dall'API: il browser carica e scarica con URL firmati di breve durata. Il backend
 * scrive sul bucket solo per verificare, scartare un caricamento non valido e per l'eliminazione
 * definitiva dell'azienda (ADR 0031).
 */
public interface ArchivioContratti {

    /** Prefisso di tutti gli oggetti di un'azienda: {@code contratti/<tenant_id>/}. */
    static String prefisso(UUID tenantId) {
        return "contratti/" + tenantId + "/";
    }

    /** Chiave dell'oggetto di una versione: {@code contratti/<tenant_id>/<id-contratto>/<id-versione>}. */
    static String chiave(UUID tenantId, UUID contrattoId, UUID versioneId) {
        return prefisso(tenantId) + contrattoId + "/" + versioneId;
    }

    boolean configurato();

    /** URL e intestazioni che il browser deve inviare con il {@code PUT}; il {@code sha256} (esadecimale) è firmato. */
    UrlFirmato urlCaricamento(String chiave, long dimensione, String sha256);

    /** URL di scarico: sempre {@code attachment} e {@code application/octet-stream}, qualunque sia il tipo del file. */
    UrlFirmato urlScaricamento(String chiave, String nomeFile);

    /** Dimensione e {@code sha256} (esadecimale) dell'oggetto caricato, o vuoto se non esiste. */
    Optional<Oggetto> verifica(String chiave);

    /** Scarta un oggetto; idempotente. */
    void elimina(String chiave);

    /** Cancella tutti gli oggetti con prefisso {@code contratti/<tenantId>/}. Idempotente. */
    void eliminaTutti(UUID tenantId);

    record UrlFirmato(String url, Map<String, String> intestazioni, Instant scadenza) {
    }

    record Oggetto(long dimensione, String sha256) {
    }
}
