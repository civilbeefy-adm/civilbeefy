package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/** Cisterna di gasolio di un cantiere (voce 1.16d). La giacenza si calcola dai movimenti. */
@Entity
@Table(name = "fuel_tanks")
public class Cisterna {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String name;

    @Column(name = "capacity_liters", nullable = false)
    private BigDecimal capacityLiters;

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

    protected Cisterna() {
    }

    Cisterna(UUID id, UUID tenantId, UUID siteId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.createdBy = utente;
        this.createdAt = at;
    }

    void aggiorna(CisternaDto.Input input, String utente, Instant at) {
        this.name = input.name().strip();
        this.capacityLiters = input.capacityLiters();
        this.notes = input.notes() == null || input.notes().isBlank() ? null : input.notes().strip();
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

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public String getName() { return name; }
    public BigDecimal getCapacityLiters() { return capacityLiters; }
    public String getNotes() { return notes; }
    public long getVersion() { return version; }
}
