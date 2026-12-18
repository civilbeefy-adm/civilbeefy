package it.civilbeefy.api.attrezzature;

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
 * Fattura di manutenzione dei mezzi (voce 1.16e): una riga per mezzo, in una colonna JSONB scritta sempre insieme alla
 * fattura (come le righe dei DDT). Costo dell'impresa, non di un cantiere (decisione 5). Cancellazione logica.
 */
@Entity
@Table(name = "equipment_maintenance_invoices")
public class FatturaManutenzione {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "supplier_name", nullable = false)
    private String supplierName;

    @Column(name = "invoice_number")
    private String invoiceNumber;

    @Column(name = "invoice_date", nullable = false)
    private LocalDate invoiceDate;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<FatturaManutenzioneDto.Riga> lines = List.of();

    private String notes;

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

    protected FatturaManutenzione() {
    }

    FatturaManutenzione(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
    }

    void scrivi(FatturaManutenzioneDto.Input i, String utente, Instant at) {
        this.supplierName = i.supplierName().strip();
        this.invoiceNumber = vuotoNull(i.invoiceNumber());
        this.invoiceDate = i.invoiceDate();
        this.lines = i.lines().stream().map(r -> new FatturaManutenzioneDto.Riga(r.id(), r.equipmentId(), r.kind(),
                r.description().strip(), r.taxableAmount(), r.reportId(), r.nextMaintenanceDue())).toList();
        this.notes = vuotoNull(i.notes());
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void markDeleted(String utente, Instant at) {
        if (deletedAt == null) {
            this.deletedAt = at;
            this.updatedBy = utente;
            this.updatedAt = at;
        }
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    private static String vuotoNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public String getSupplierName() { return supplierName; }
    public String getInvoiceNumber() { return invoiceNumber; }
    public LocalDate getInvoiceDate() { return invoiceDate; }
    public List<FatturaManutenzioneDto.Riga> getLines() { return lines; }
    public String getNotes() { return notes; }
    public Instant getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
