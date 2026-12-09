package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Materiale dell'elenco, unico per azienda (voce 1.14a). {@code unitCost} vuoto = «costo da completare». La
 * cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "materials")
public class Materiale {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String unit;

    private String category;

    @Column(name = "unit_cost")
    private BigDecimal unitCost;

    @Column(name = "supplier_name")
    private String supplierName;

    @Column(name = "min_stock")
    private BigDecimal minStock;

    private String notes;

    @Column(nullable = false)
    private boolean active = true;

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

    protected Materiale() {
    }

    public Materiale(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
    }

    void scrivi(MaterialeDto.Input i, String utente, Instant at) {
        this.name = i.name().strip();
        this.unit = i.unit().strip();
        this.category = vuotoANull(i.category());
        this.unitCost = i.unitCost();
        this.supplierName = vuotoANull(i.supplierName());
        this.minStock = i.minStock();
        this.notes = vuotoANull(i.notes());
        this.active = i.active() == null || i.active();
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void cancella(String utente, Instant at) {
        this.deletedAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public String getName() { return name; }
    public String getUnit() { return unit; }
    public String getCategory() { return category; }
    public BigDecimal getUnitCost() { return unitCost; }
    public String getSupplierName() { return supplierName; }
    public BigDecimal getMinStock() { return minStock; }
    public String getNotes() { return notes; }
    public boolean isActive() { return active; }
    public long getVersion() { return version; }
}
