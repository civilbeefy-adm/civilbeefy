package it.civilbeefy.api.utenti;

import java.sql.Array;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;

import it.civilbeefy.api.accesso.GestioneRuoliService;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.DettaglioImportazione;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.Importazione;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.ImportazioneInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RigaImportata;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RigaImportazione;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Importazione degli utenti da file in background (voce 2.11c). La richiesta salva le righe e risponde subito; le
 * righe si creano poi in parallelo ({@link EsecutoreImportazioniConfig#PARALLELE} alla volta) senza mandare l'email
 * d'invito, e ognuna registra il proprio esito in {@code user_import_rows}: lo storico dice, per ogni persona, se è
 * stata creata o perché no.
 *
 * <p>Il limite del piano e i ruoli assegnabili si verificano all'avvio, una volta sola; le righe oltre i posti rimasti
 * vanno in errore senza toccare il provider di identità.
 */
@Service
public class ImportazioneUtentiService {

    private static final Logger LOG = LoggerFactory.getLogger(ImportazioneUtentiService.class);
    /** Un'importazione ancora «in corso» dopo questo tempo si è fermata (riavvio del server): si chiude in errore. */
    private static final String SCADENZA = "1 hour";

    private final UtentiAziendaService utenti;
    private final GestioneRuoliService ruoli;
    private final AmministrazioneIdentita identity;
    private final AbilitazioniService entitlements;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ExecutorService esecutore;

    public ImportazioneUtentiService(UtentiAziendaService utenti, GestioneRuoliService ruoli,
                                     AmministrazioneIdentita identity, AbilitazioniService entitlements,
                                     JdbcTemplate jdbc, TransactionTemplate tx,
                                     @Qualifier("esecutoreImportazioni") ExecutorService esecutore) {
        this.utenti = utenti;
        this.ruoli = ruoli;
        this.identity = identity;
        this.entitlements = entitlements;
        this.jdbc = jdbc;
        this.tx = tx;
        this.esecutore = esecutore;
    }

    /** Salva l'importazione e la avvia in background; restituisce subito lo stato iniziale. */
    public Importazione avvia(ImportazioneInput input, GestioneRuoliService.Attore attore, String actorName) {
        UUID tenantId = ContestoTenant.require();
        List<RigaImportazione> righe = input.rows();
        Set<String> tuttiIRuoli = new LinkedHashSet<>();
        for (RigaImportazione r : righe) {
            if (new LinkedHashSet<>(r.roles()).size() != r.roles().size()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ruoli ripetuti per " + r.email());
            }
            tuttiIRuoli.addAll(r.roles());
        }
        ruoli.verificaAssegnabili(tuttiIRuoli, attore);
        int posti = Math.max(0, entitlements.current().maxUsers() - identity.countUsers(tenantId));

        UUID importId = UUID.randomUUID();
        List<UUID> idRighe = new ArrayList<>();
        tx.executeWithoutResult(status -> {
            jdbc.update("""
                    INSERT INTO user_imports (id, tenant_id, file_name, total, created_by, created_by_name)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, importId, tenantId, input.fileName(), righe.size(), attore.id(), actorName);
            for (int i = 0; i < righe.size(); i++) {
                RigaImportazione r = righe.get(i);
                UUID id = UUID.randomUUID();
                idRighe.add(id);
                jdbc.update(con -> {
                    var ps = con.prepareStatement("""
                            INSERT INTO user_import_rows (id, tenant_id, import_id, position, email, first_name,
                                                          last_name, roles)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """);
                    ps.setObject(1, id);
                    ps.setObject(2, tenantId);
                    ps.setObject(3, importId);
                    ps.setInt(4, idRighe.size());
                    ps.setString(5, r.email().trim());
                    ps.setString(6, r.firstName().trim());
                    ps.setString(7, r.lastName().trim());
                    ps.setArray(8, con.createArrayOf("text", r.roles().toArray()));
                    return ps;
                });
            }
        });

        List<CompletableFuture<Void>> lavori = new ArrayList<>();
        for (int i = 0; i < righe.size(); i++) {
            UUID idRiga = idRighe.get(i);
            RigaImportazione riga = righe.get(i);
            if (i >= posti) {
                esito(tenantId, idRiga, null, "Raggiunto il numero massimo di utenti del piano");
                continue;
            }
            lavori.add(CompletableFuture.runAsync(() -> ContestoTenant.runAs(tenantId,
                    () -> creaRiga(tenantId, importId, idRiga, riga, attore, actorName)), esecutore));
        }
        CompletableFuture.allOf(lavori.toArray(CompletableFuture[]::new))
                .whenComplete((ok, errore) -> ContestoTenant.runAs(tenantId, () -> chiudi(tenantId, importId)));
        return leggi(tenantId, importId);
    }

    private void creaRiga(UUID tenantId, UUID importId, UUID idRiga, RigaImportazione riga,
                          GestioneRuoliService.Attore attore, String actorName) {
        try {
            String userId = utenti.creaDaImportazione(tenantId, new NuovoUtenteTenant(riga.email().trim(),
                    riga.firstName().trim(), riga.lastName().trim()), new LinkedHashSet<>(riga.roles()), attore,
                    actorName, importId).id();
            esito(tenantId, idRiga, userId, null);
        } catch (RuntimeException e) {
            esito(tenantId, idRiga, null, messaggio(e));
        }
    }

    private static String messaggio(RuntimeException e) {
        String motivo = e instanceof ResponseStatusException rse ? rse.getReason() : e.getMessage();
        return motivo == null || motivo.isBlank() ? "Errore imprevisto" : motivo;
    }

    private void esito(UUID tenantId, UUID idRiga, String userId, String errore) {
        try {
            tx.executeWithoutResult(status -> jdbc.update("""
                    UPDATE user_import_rows SET status = ?, user_id = ?, error = ?, processed_at = now()
                    WHERE tenant_id = ? AND id = ?
                    """, errore == null ? "created" : "error", userId, errore, tenantId, idRiga));
        } catch (RuntimeException e) {
            LOG.warn("Esito della riga {} non registrato: {}", idRiga, e.toString());
        }
    }

    private void chiudi(UUID tenantId, UUID importId) {
        try {
            tx.executeWithoutResult(status -> jdbc.update("""
                    UPDATE user_imports SET status = 'done', finished_at = now() WHERE tenant_id = ? AND id = ?
                    """, tenantId, importId));
        } catch (RuntimeException e) {
            LOG.warn("Importazione {} non chiusa: {}", importId, e.toString());
        }
    }

    /** Storico dell'azienda, dalla più recente. */
    public List<Importazione> elenco() {
        UUID tenantId = ContestoTenant.require();
        chiudiInterrotte(tenantId);
        return tx.execute(status -> jdbc.query(SELECT_IMPORTAZIONE + """
                WHERE i.tenant_id = ? GROUP BY i.id ORDER BY i.created_at DESC LIMIT 50
                """, IMPORTAZIONE, tenantId));
    }

    /** Un'importazione con l'esito di ogni riga; un'altra azienda la vede come inesistente. */
    public DettaglioImportazione dettaglio(UUID importId) {
        UUID tenantId = ContestoTenant.require();
        chiudiInterrotte(tenantId);
        Importazione importazione = leggi(tenantId, importId);
        List<RigaImportata> righe = tx.execute(status -> jdbc.query("""
                SELECT position, email, first_name, last_name, roles, status, error, user_id, processed_at
                FROM user_import_rows WHERE tenant_id = ? AND import_id = ? ORDER BY position
                """, (rs, n) -> new RigaImportata(rs.getInt("position"), rs.getString("email"),
                rs.getString("first_name"), rs.getString("last_name"), testi(rs.getArray("roles")),
                rs.getString("status"), rs.getString("error"), rs.getString("user_id"),
                istante(rs.getTimestamp("processed_at"))), tenantId, importId));
        return new DettaglioImportazione(importazione, righe);
    }

    private Importazione leggi(UUID tenantId, UUID importId) {
        return tx.execute(status -> jdbc.query(SELECT_IMPORTAZIONE + """
                WHERE i.tenant_id = ? AND i.id = ? GROUP BY i.id
                """, IMPORTAZIONE, tenantId, importId)).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Importazione non trovata"));
    }

    /** Righe rimaste in attesa dopo un riavvio del server: si chiudono in errore, da reimportare. */
    private void chiudiInterrotte(UUID tenantId) {
        tx.executeWithoutResult(status -> {
            jdbc.update("""
                    UPDATE user_import_rows r SET status = 'error', processed_at = now(),
                        error = 'Importazione interrotta (riavvio del server): importa di nuovo questa riga'
                    FROM user_imports i
                    WHERE r.tenant_id = ? AND i.tenant_id = r.tenant_id AND i.id = r.import_id
                      AND i.status = 'running' AND r.status = 'pending' AND i.created_at < now() - interval '%s'
                    """.formatted(SCADENZA), tenantId);
            jdbc.update("""
                    UPDATE user_imports SET status = 'done', finished_at = now()
                    WHERE tenant_id = ? AND status = 'running' AND created_at < now() - interval '%s'
                    """.formatted(SCADENZA), tenantId);
        });
    }

    private static final String SELECT_IMPORTAZIONE = """
            SELECT i.id, i.file_name, i.status, i.total, i.created_by_name, i.created_at, i.finished_at,
                   count(r.id) FILTER (WHERE r.status = 'created') AS created,
                   count(r.id) FILTER (WHERE r.status = 'error') AS errors,
                   count(r.id) FILTER (WHERE r.status = 'pending') AS pending
            FROM user_imports i LEFT JOIN user_import_rows r ON r.tenant_id = i.tenant_id AND r.import_id = i.id
            """;

    private static final RowMapper<Importazione> IMPORTAZIONE = (rs, n) -> new Importazione(
            rs.getObject("id", UUID.class), rs.getString("file_name"), rs.getString("status"), rs.getInt("total"),
            rs.getInt("created"), rs.getInt("errors"), rs.getInt("pending"), rs.getString("created_by_name"),
            istante(rs.getTimestamp("created_at")), istante(rs.getTimestamp("finished_at")));

    private static Instant istante(Timestamp t) {
        return t == null ? null : t.toInstant();
    }

    private static List<String> testi(Array array) throws SQLException {
        return array == null ? List.of() : Arrays.stream((Object[]) array.getArray()).map(String::valueOf).toList();
    }
}
