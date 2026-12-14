package it.civilbeefy.api.maestranze;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Squadra di un cantiere (voce 1.12m, ADR 0060): nome, cantiere, caposquadra. Una squadra non cambia cantiere: se ne
 * crea una nuova. Cancellazione logica (ADR 0018).
 */
@Entity
@Table(name = "squadre")
public class Squadra {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String name;

    @Column(name = "leader_id", nullable = false)
    private UUID leaderId;

    @Column(nullable = false)
    private boolean active = true;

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

    protected Squadra() {
    }

    public Squadra(UUID id, UUID tenantId, UUID siteId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    public void aggiorna(SquadraDto.Input d, String utente, Instant at) {
        this.name = d.name().strip();
        this.leaderId = d.leaderId();
        this.active = d.active();
        this.notes = d.notes() == null || d.notes().isBlank() ? null : d.notes().strip();
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Cancellazione logica, idempotente. */
    public void markDeleted(String utente, Instant at) {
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
    public UUID getSiteId() { return siteId; }
    public String getName() { return name; }
    public UUID getLeaderId() { return leaderId; }
    public boolean isActive() { return active; }
    public String getNotes() { return notes; }
    public long getVersion() { return version; }
}
