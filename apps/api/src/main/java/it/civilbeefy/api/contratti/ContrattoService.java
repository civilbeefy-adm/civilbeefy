package it.civilbeefy.api.contratti;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoDto;
import it.civilbeefy.api.contratti.ContrattiDtos.ContrattoInput;
import it.civilbeefy.api.contratti.ContrattiDtos.FileInput;
import it.civilbeefy.api.contratti.ContrattiDtos.VersioneDto;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Contratti e versioni dei file delle aziende (tabelle {@code tenant_contracts} e
 * {@code tenant_contract_files}, visibili solo alla piattaforma: RLS con {@code app.worker =
 * 'platform-admin'}). Non apre transazioni né worker: li fornisce l'orchestrazione della console,
 * che registra anche {@code platform_audit}. Ogni query filtra per azienda, anche se la RLS non lo
 * richiede (difesa in profondità): un contratto di un'altra azienda risulta inesistente.
 */
@Component
public class ContrattoService {

    private static final String SELECT = """
            SELECT c.id, c.title, c.signed_on, c.starts_on, c.ends_on, c.notes, c.created_at, c.updated_at,
                   f.id, f.file_name, f.mime_type, f.size_bytes, f.sha256, f.uploaded_at, f.uploaded_by_name,
                   (SELECT count(*) FROM tenant_contract_files x WHERE x.contract_id = c.id)
            FROM tenant_contracts c
            LEFT JOIN LATERAL (SELECT * FROM tenant_contract_files x WHERE x.contract_id = c.id
                               ORDER BY x.uploaded_at DESC, x.id DESC LIMIT 1) f ON true
            """;

    private final JdbcTemplate jdbc;
    private final ArchivioContratti archivio;
    private final ContrattiProperties properties;

    ContrattoService(JdbcTemplate jdbc, ArchivioContratti archivio, ContrattiProperties properties) {
        this.jdbc = jdbc;
        this.archivio = archivio;
        this.properties = properties;
    }

    public ArchivioContratti archivio() {
        return archivio;
    }

    // --- Contratti ---------------------------------------------------------------------------

    /** Per firma più recente; chi non ha la data di firma in fondo. */
    public List<ContrattoDto> elenco(UUID tenantId) {
        return jdbc.query(SELECT + " WHERE c.tenant_id = ? ORDER BY c.signed_on DESC NULLS LAST, c.created_at DESC",
                (rs, n) -> contratto(rs), tenantId);
    }

    public Optional<ContrattoDto> trova(UUID tenantId, UUID id) {
        return jdbc.query(SELECT + " WHERE c.tenant_id = ? AND c.id = ?", (rs, n) -> contratto(rs), tenantId, id)
                .stream().findFirst();
    }

    public boolean esiste(UUID tenantId, UUID id) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_contracts WHERE tenant_id = ? AND id = ?", Integer.class, tenantId, id);
        return n != null && n > 0;
    }

    /** Crea o aggiorna (upsert idempotente con l'id scelto dal client); {@code true} se l'ha creato. */
    public boolean salva(UUID tenantId, UUID id, ContrattoInput in, String adminId) {
        require(in.endsOn() == null || in.startsOn() == null || !in.endsOn().isBefore(in.startsOn()),
                "La scadenza non può precedere la decorrenza");
        String title = in.title().trim();
        require(!title.isEmpty(), "Il titolo è obbligatorio");
        int updated = jdbc.update("""
                UPDATE tenant_contracts SET title = ?, signed_on = ?, starts_on = ?, ends_on = ?, notes = ?,
                       updated_at = now(), updated_by = ?
                WHERE id = ? AND tenant_id = ?
                """, title, date(in.signedOn()), date(in.startsOn()), date(in.endsOn()), blankToNull(in.notes()),
                adminId, id, tenantId);
        if (updated > 0) {
            return false;
        }
        // Un id già usato da un contratto di un'altra azienda non si può riutilizzare.
        Integer taken = jdbc.queryForObject("SELECT count(*) FROM tenant_contracts WHERE id = ?", Integer.class, id);
        if (taken != null && taken > 0) {
            throw new ContrattoException(HttpStatus.CONFLICT, "Identificativo già in uso");
        }
        jdbc.update("""
                INSERT INTO tenant_contracts (id, tenant_id, title, signed_on, starts_on, ends_on, notes,
                                              created_by, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, id, tenantId, title, date(in.signedOn()), date(in.startsOn()), date(in.endsOn()),
                blankToNull(in.notes()), adminId, adminId);
        return true;
    }

    // --- Versioni dei file -------------------------------------------------------------------

    public List<VersioneDto> versioni(UUID tenantId, UUID contrattoId) {
        return jdbc.query("""
                SELECT id, file_name, mime_type, size_bytes, sha256, uploaded_at, uploaded_by_name
                FROM tenant_contract_files WHERE tenant_id = ? AND contract_id = ?
                ORDER BY uploaded_at DESC, id DESC
                """, (rs, n) -> versione(rs, 1), tenantId, contrattoId);
    }

    public Optional<VersioneDto> versione(UUID tenantId, UUID contrattoId, UUID versioneId) {
        return jdbc.query("""
                SELECT id, file_name, mime_type, size_bytes, sha256, uploaded_at, uploaded_by_name
                FROM tenant_contract_files WHERE tenant_id = ? AND contract_id = ? AND id = ?
                """, (rs, n) -> versione(rs, 1), tenantId, contrattoId, versioneId).stream().findFirst();
    }

    /** Dimensione entro il limite e SHA-256 normalizzato (minuscolo); nome ripulito da percorsi e caratteri di controllo. */
    public FileInput validaFile(FileInput in) {
        require(in.sizeBytes() <= properties.maxSizeBytes(),
                "Il file supera il limite di " + (properties.maxSizeBytes() / (1024 * 1024)) + " MB");
        String name = in.fileName().replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).replaceAll("\\p{Cntrl}", "").trim();
        require(!name.isEmpty(), "Nome del file non valido");
        String mime = in.mimeType() == null || in.mimeType().isBlank() ? null : in.mimeType().replaceAll("\\p{Cntrl}", "");
        return new FileInput(name, mime, in.sizeBytes(), in.sha256().toLowerCase());
    }

    /** Registra la versione; {@code false} se esisteva già (conferma ripetuta). */
    public boolean registraVersione(UUID tenantId, UUID contrattoId, UUID versioneId, FileInput file,
                                    String adminId, String adminName) {
        return jdbc.update("""
                INSERT INTO tenant_contract_files (id, contract_id, tenant_id, storage_key, file_name, mime_type,
                                                   size_bytes, sha256, uploaded_by, uploaded_by_name)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING
                """, versioneId, contrattoId, tenantId, ArchivioContratti.chiave(tenantId, contrattoId, versioneId),
                file.fileName(), file.mimeType(), file.sizeBytes(), file.sha256(), adminId, adminName) > 0;
    }

    /** Ci sono file registrati per l'azienda? (serve a non dare per cancellati dei contratti se l'archivio è spento). */
    public boolean haFile(UUID tenantId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_contract_files WHERE tenant_id = ?", Integer.class, tenantId);
        return n != null && n > 0;
    }

    // --- Eliminazione definitiva dell'azienda (ADR 0031) ----------------------------------------

    /**
     * Cancella i contratti dell'azienda dall'archivio (prefisso {@code contratti/<tenant_id>/}). Va chiamata
     * PRIMA della cancellazione del tenant: se l'archivio fallisce l'azienda resta com'è e si può ripetere.
     * Con l'archivio spento ma file registrati l'operazione si ferma, invece di lasciare file orfani.
     */
    public void eliminaFile(UUID tenantId, boolean haFile) {
        if (archivio.configurato()) {
            archivio.eliminaTutti(tenantId);
        } else if (haFile) {
            throw new ContrattoException(HttpStatus.SERVICE_UNAVAILABLE,
                    "L'archivio dei contratti non è configurato: impossibile cancellare i file dell'azienda");
        }
    }

    // --- Mappatura -----------------------------------------------------------------------------

    private static ContrattoDto contratto(ResultSet rs) throws SQLException {
        VersioneDto current = rs.getObject(9) == null ? null : versione(rs, 9);
        return new ContrattoDto(rs.getObject(1, UUID.class), rs.getString(2), local(rs, 3), local(rs, 4),
                local(rs, 5), rs.getString(6), rs.getTimestamp(7).toInstant(), rs.getTimestamp(8).toInstant(),
                current, rs.getInt(16));
    }

    private static VersioneDto versione(ResultSet rs, int first) throws SQLException {
        Timestamp uploaded = rs.getTimestamp(first + 5);
        return new VersioneDto(rs.getObject(first, UUID.class), rs.getString(first + 1), rs.getString(first + 2),
                rs.getLong(first + 3), rs.getString(first + 4), uploaded.toInstant(), rs.getString(first + 6));
    }

    private static LocalDate local(ResultSet rs, int column) throws SQLException {
        java.sql.Date d = rs.getDate(column);
        return d == null ? null : d.toLocalDate();
    }

    private static java.sql.Date date(LocalDate d) {
        return d == null ? null : java.sql.Date.valueOf(d);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static void require(boolean ok, String message) {
        if (!ok) {
            throw new ContrattoException(HttpStatus.BAD_REQUEST, message);
        }
    }
}
