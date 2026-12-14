package it.civilbeefy.api.attrezzature;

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
 * Ore lavorate da un mezzo in un giorno su un cantiere (voce 1.16c). Una sola riga per mezzo e giorno: la scrivono
 * sia il rapportino sia il registro delle ore, così le stesse ore non si contano due volte.
 */
@Entity
@Table(name = "equipment_hours")
public class OraMacchina {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "equipment_id", nullable = false)
    private UUID equipmentId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "work_date", nullable = false)
    private LocalDate workDate;

    @Column(nullable = false)
    private BigDecimal hours;

    @Column(nullable = false)
    private String source;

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

    protected OraMacchina() {
    }

    OraMacchina(UUID id, UUID tenantId, UUID equipmentId, LocalDate workDate, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.equipmentId = equipmentId;
        this.workDate = workDate;
        this.createdBy = utente;
        this.createdAt = at;
    }

    /** Ore, cantiere, provenienza e nota: l'ultimo invio sostituisce i valori (niente somme). */
    void segna(UUID cantiere, BigDecimal ore, String provenienza, String nota, String utente, Instant at) {
        this.siteId = cantiere;
        this.hours = ore;
        this.source = provenienza;
        this.notes = nota == null || nota.isBlank() ? null : nota.strip();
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
    public UUID getEquipmentId() { return equipmentId; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getWorkDate() { return workDate; }
    public BigDecimal getHours() { return hours; }
    public String getSource() { return source; }
    public String getNotes() { return notes; }
    public String getUpdatedBy() { return updatedBy; }
    public long getVersion() { return version; }
}
