package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Costo del cantiere scritto a mano o caricato dal modello Excel (voce 1.17a): si somma ai costi calcolati da ore, DDT,
 * attrezzature e SAL. L'id è generato dal client (UUID v7); la cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "site_costs")
public class CostoCantiere {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String category;

    @Column(nullable = false)
    private String description;

    @Column(nullable = false)
    private BigDecimal amount;

    @Column(name = "cost_date", nullable = false)
    private LocalDate costDate;

    @Column(name = "wbs_task_id")
    private UUID wbsTaskId;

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

    protected CostoCantiere() {
    }

    CostoCantiere(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void aggiorna(CostoCantiereDto.Input d, String utente, Instant at) {
        this.siteId = d.siteId();
        this.category = d.category();
        this.description = d.description().strip();
        this.amount = d.amount();
        this.costDate = d.costDate();
        this.wbsTaskId = d.wbsTaskId();
        this.deletedAt = null;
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

    public UUID getId() {
        return id;
    }

    public UUID getSiteId() {
        return siteId;
    }

    public String getCategory() {
        return category;
    }

    public String getDescription() {
        return description;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public LocalDate getCostDate() {
        return costDate;
    }

    public UUID getWbsTaskId() {
        return wbsTaskId;
    }

    public long getVersion() {
        return version;
    }
}
