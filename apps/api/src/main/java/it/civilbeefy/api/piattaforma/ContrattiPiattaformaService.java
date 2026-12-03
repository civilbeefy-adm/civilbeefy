package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.contratti.ArchivioContratti;
import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoInput;
import it.civilbeefy.api.contratti.ContrattiDtos.FileInput;
import it.civilbeefy.api.contratti.ContrattiDtos.UrlCaricamentoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.UrlScaricamentoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.VersioneDto;
import it.civilbeefy.api.contratti.ContrattoService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Contratti di un'azienda dalla console (voce 1.3): apre transazione e worker {@code platform-admin}
 * e registra ogni operazione in {@code platform_audit} (mai URL firmati né contenuto dei file).
 * Le chiamate a S3 stanno fuori dalle transazioni.
 */
@Service
public class ContrattiPiattaformaService {

    private final PiattaformaService piattaforma;
    private final ContrattoService contratti;

    public ContrattiPiattaformaService(PiattaformaService piattaforma, ContrattoService contratti) {
        this.piattaforma = piattaforma;
        this.contratti = contratti;
    }

    public List<ContrattoDto> elenco(UUID tenantId) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            return contratti.elenco(tenantId);
        });
    }

    /** Crea o aggiorna il contratto (upsert idempotente con l'id scelto dal client). */
    public ContrattoDto salva(UUID tenantId, UUID id, ContrattoInput input, AmministratorePiattaforma admin) {
        return piattaforma.asPlatform(() -> {
            piattaforma.requireTenant(tenantId);
            boolean created = contratti.salva(tenantId, id, input, admin.id());
            piattaforma.audit(tenantId, admin, created ? "contract.create" : "contract.update",
                    Map.of("contractId", id, "title", input.title().trim()));
            return contratti.trova(tenantId, id).orElseThrow();
        });
    }

    public List<VersioneDto> versioni(UUID tenantId, UUID contrattoId) {
        return piattaforma.asPlatform(() -> {
            richiedi(tenantId, contrattoId);
            return contratti.versioni(tenantId, contrattoId);
        });
    }

    /** Primo passo: URL {@code PUT} firmato per il file (dimensione e SHA-256 firmati). Non scrive nulla. */
    public UrlCaricamentoDto urlCaricamento(UUID tenantId, UUID contrattoId, UUID versioneId, FileInput richiesta) {
        FileInput file = contratti.validaFile(richiesta);
        archivioPronto();
        piattaforma.asPlatform(() -> {
            richiedi(tenantId, contrattoId);
            if (contratti.versione(tenantId, contrattoId, versioneId).isPresent()) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Versione già registrata");
            }
            return null;
        });
        var url = contratti.archivio().urlCaricamento(
                ArchivioContratti.chiave(tenantId, contrattoId, versioneId), file.sizeBytes(), file.sha256());
        return new UrlCaricamentoDto(url.url(), url.intestazioni(), url.scadenza());
    }

    /**
     * Secondo passo: verifica sull'archivio dimensione e SHA-256 e registra la versione. Ripetibile: se la
     * versione c'è già con gli stessi dati risponde come la prima volta, senza toccare S3.
     */
    public VersioneDto conferma(UUID tenantId, UUID contrattoId, UUID versioneId, FileInput richiesta,
                                AmministratorePiattaforma admin) {
        FileInput file = contratti.validaFile(richiesta);
        archivioPronto();
        VersioneDto existing = piattaforma.asPlatform(() -> {
            richiedi(tenantId, contrattoId);
            return contratti.versione(tenantId, contrattoId, versioneId).orElse(null);
        });
        if (existing != null) {
            if (existing.sizeBytes() != file.sizeBytes() || !existing.sha256().equals(file.sha256())) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Versione già registrata con altri dati");
            }
            return existing;
        }
        String key = ArchivioContratti.chiave(tenantId, contrattoId, versioneId);
        var oggetto = contratti.archivio().verifica(key).orElseThrow(
                () -> new PiattaformaException(HttpStatus.BAD_REQUEST, "File non ancora caricato"));
        if (oggetto.dimensione() != file.sizeBytes() || !file.sha256().equals(oggetto.sha256())) {
            contratti.archivio().elimina(key);
            throw new PiattaformaException(HttpStatus.BAD_REQUEST,
                    "Il file caricato non corrisponde a dimensione e SHA-256 dichiarati: caricalo di nuovo");
        }
        return piattaforma.asPlatform(() -> {
            richiedi(tenantId, contrattoId);
            boolean inserted = contratti.registraVersione(tenantId, contrattoId, versioneId, file, admin.id(), admin.name());
            if (inserted) {
                piattaforma.audit(tenantId, admin, "contract.file.upload", Map.of("contractId", contrattoId,
                        "fileId", versioneId, "fileName", file.fileName(), "sizeBytes", file.sizeBytes()));
            }
            return contratti.versione(tenantId, contrattoId, versioneId)
                    .orElseThrow(() -> new PiattaformaException(HttpStatus.CONFLICT, "Identificativo già in uso"));
        });
    }

    /** URL di scarico firmato (10 minuti, sempre {@code attachment}); l'operazione si registra nel registro. */
    public UrlScaricamentoDto urlScaricamento(UUID tenantId, UUID contrattoId, UUID versioneId,
                                              AmministratorePiattaforma admin) {
        archivioPronto();
        return piattaforma.asPlatform(() -> {
            richiedi(tenantId, contrattoId);
            VersioneDto v = contratti.versione(tenantId, contrattoId, versioneId).orElseThrow(
                    () -> new PiattaformaException(HttpStatus.NOT_FOUND, "Versione non trovata"));
            var url = contratti.archivio().urlScaricamento(
                    ArchivioContratti.chiave(tenantId, contrattoId, versioneId), v.fileName());
            piattaforma.audit(tenantId, admin, "contract.file.download",
                    Map.of("contractId", contrattoId, "fileId", versioneId));
            return new UrlScaricamentoDto(url.url(), url.scadenza());
        });
    }

    /** Azienda e contratto devono esistere (e il contratto essere di quell'azienda): altrimenti 404. */
    private void richiedi(UUID tenantId, UUID contrattoId) {
        piattaforma.requireTenant(tenantId);
        if (!contratti.esiste(tenantId, contrattoId)) {
            throw new PiattaformaException(HttpStatus.NOT_FOUND, "Contratto non trovato");
        }
    }

    private void archivioPronto() {
        if (!contratti.archivio().configurato()) {
            throw new PiattaformaException(HttpStatus.SERVICE_UNAVAILABLE, "Archivio dei contratti non configurato");
        }
    }
}
