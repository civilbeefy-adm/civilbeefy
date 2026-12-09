package it.civilbeefy.api.materiali;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * DDT (documento di trasporto) di un cantiere, voce 1.14a. Le righe sono una colonna JSONB validata dall'API: si
 * scrivono sempre insieme al DDT. Lo stato passa da «da controllare» a «confermato» (che scrive i movimenti) e non
 * torna indietro. La cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "delivery_notes")
public class Ddt {

    static final String DA_CONTROLLARE = "to_review";
    static final String CONFERMATO = "confirmed";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "supplier_name")
    private String supplierName;

    private String number;

    @Column(name = "note_date")
    private LocalDate noteDate;

    @Column(name = "wbs_task_id")
    private UUID wbsTaskId;

    @Column(nullable = false)
    private String status = DA_CONTROLLARE;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<DdtDto.Riga> lines = List.of();

    private String notes;

    @Column(name = "ai_status", nullable = false)
    private String aiStatus = "none";

    @Column(name = "ai_error")
    private String aiError;

    @Column(name = "uploaded_by", nullable = false)
    private String uploadedBy;

    @Column(name = "confirmed_by")
    private String confirmedBy;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Column(name = "modified_by")
    private String modifiedBy;

    @Column(name = "modified_at")
    private Instant modifiedAt;

    @Version
    @Column(nullable = false)
    private long version;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Column(name = "created_by")
    private String createdBy;

    @Column(name = "updated_by")
    private String updatedBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Ddt() {
    }

    public Ddt(UUID id, UUID tenantId, UUID siteId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.uploadedBy = utente;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /** Cosa scrive chi carica soltanto (operaio, caposquadra): cantiere e nota, il resto lo controlla il capocantiere. */
    void scriviCaricamento(UUID cantiere, String nota, String utente, Instant at) {
        this.siteId = cantiere;
        this.notes = Materiale.vuotoANull(nota);
        tocca(utente, at);
    }

    /** Dati e righe dal capocantiere (o da chi gestisce i DDT). */
    void scrivi(DdtDto.Input i, List<DdtDto.Riga> righe, String utente, Instant at) {
        this.siteId = i.siteId();
        this.supplierName = Materiale.vuotoANull(i.supplierName());
        this.number = Materiale.vuotoANull(i.number());
        this.noteDate = i.noteDate();
        this.wbsTaskId = i.wbsTaskId();
        this.notes = Materiale.vuotoANull(i.notes());
        this.lines = List.copyOf(righe);
        tocca(utente, at);
    }

    /** Prima conferma: «confermato da»; le successive sono modifiche: «modificato da». */
    void conferma(String utente, Instant at) {
        if (isConfirmed()) {
            this.modifiedBy = utente;
            this.modifiedAt = at;
        } else {
            this.status = CONFERMATO;
            this.confirmedBy = utente;
            this.confirmedAt = at;
        }
    }

    void cancella(String utente, Instant at) {
        this.deletedAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /**
     * Risultato della lettura con IA: riempie solo i campi ancora vuoti e le righe se non ce ne sono, così non
     * sovrascrive quello che il capocantiere ha già scritto.
     */
    void applicaLettura(String fornitore, String numero, LocalDate data, List<DdtDto.Riga> righe) {
        if (supplierName == null) {
            this.supplierName = Materiale.vuotoANull(fornitore);
        }
        if (number == null) {
            this.number = Materiale.vuotoANull(numero);
        }
        if (noteDate == null) {
            this.noteDate = data;
        }
        if (getLines().isEmpty() && !righe.isEmpty()) {
            this.lines = List.copyOf(righe);
        }
        lettura("done", null);
    }

    void lettura(String stato, String errore) {
        this.aiStatus = stato;
        this.aiError = errore;
    }

    private void tocca(String utente, Instant at) {
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public boolean isConfirmed() {
        return CONFERMATO.equals(status);
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getSiteId() { return siteId; }
    public String getSupplierName() { return supplierName; }
    public String getNumber() { return number; }
    public LocalDate getNoteDate() { return noteDate; }
    public UUID getWbsTaskId() { return wbsTaskId; }
    public String getStatus() { return status; }
    public List<DdtDto.Riga> getLines() { return lines == null ? List.of() : lines; }
    public String getNotes() { return notes; }
    public String getAiStatus() { return aiStatus; }
    public String getAiError() { return aiError; }
    public String getUploadedBy() { return uploadedBy; }
    public String getConfirmedBy() { return confirmedBy; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public String getModifiedBy() { return modifiedBy; }
    public Instant getModifiedAt() { return modifiedAt; }
    public long getVersion() { return version; }
    public Instant getCreatedAt() { return createdAt; }
}
