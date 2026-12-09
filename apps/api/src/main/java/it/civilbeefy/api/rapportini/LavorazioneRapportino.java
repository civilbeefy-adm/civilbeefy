package it.civilbeefy.api.rapportini;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Lavorazioni di un gruppo del rapportino (voce 1.13a): una squadra della ditta ({@code team}, chiave = id del
 * caposquadra), una persona della ditta senza squadra ({@code person}, chiave = id della persona) o una ditta in
 * subappalto o cottimo ({@code company}, chiave = nome della ditta).
 */
@Entity
@Table(name = "daily_report_works")
public class LavorazioneRapportino {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "report_id", nullable = false)
    private UUID reportId;

    @Column(name = "group_kind", nullable = false)
    private String groupKind;

    @Column(name = "group_key", nullable = false)
    private String groupKey;

    private String description;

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

    protected LavorazioneRapportino() {
    }

    public LavorazioneRapportino(UUID id, UUID tenantId, UUID reportId, String groupKind, String groupKey,
                                 String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.reportId = reportId;
        this.groupKind = groupKind;
        this.groupKey = groupKey;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    void scrivi(String descrizione, String utente, Instant at) {
        this.description = descrizione == null || descrizione.isBlank() ? null : descrizione.strip();
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Cancellazione logica, idempotente. */
    void markDeleted(String utente, Instant at) {
        if (deletedAt != null) {
            return;
        }
        this.deletedAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getReportId() { return reportId; }
    public String getGroupKind() { return groupKind; }
    public String getGroupKey() { return groupKey; }
    public String getDescription() { return description; }
    public long getVersion() { return version; }
}
