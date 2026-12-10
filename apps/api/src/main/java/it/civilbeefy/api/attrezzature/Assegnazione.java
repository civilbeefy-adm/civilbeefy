package it.civilbeefy.api.attrezzature;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Quantità di un'attrezzatura di proprietà caricata su un cantiere (voce 1.16a). Una riga attiva per attrezzatura e
 * cantiere; rilasciare tutto la cancella (logicamente).
 */
@Entity
@Table(name = "equipment_assignments")
public class Assegnazione {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "equipment_id", nullable = false)
    private UUID equipmentId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private int quantity;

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

    protected Assegnazione() {
    }

    Assegnazione(UUID id, UUID tenantId, UUID equipmentId, UUID siteId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.equipmentId = equipmentId;
        this.siteId = siteId;
        this.createdBy = utente;
        this.createdAt = at;
        segna(utente, at);
    }

    void imposta(int quantita, String utente, Instant at) {
        this.quantity = quantita;
        this.deletedAt = null;
        segna(utente, at);
    }

    /** Rilascio completo, idempotente. */
    void rilascia(String utente, Instant at) {
        if (deletedAt == null) {
            this.deletedAt = at;
            segna(utente, at);
        }
    }

    private void segna(String utente, Instant at) {
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getEquipmentId() { return equipmentId; }
    public UUID getSiteId() { return siteId; }
    public int getQuantity() { return quantity; }
    public long getVersion() { return version; }
}
