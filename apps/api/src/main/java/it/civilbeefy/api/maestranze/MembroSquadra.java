package it.civilbeefy.api.maestranze;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/** Una persona in una squadra, dal giorno al giorno (storico, voce 1.12m). */
@Entity
@Table(name = "squadra_membri")
public class MembroSquadra {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "squad_id", nullable = false)
    private UUID squadId;

    @Column(name = "worker_id", nullable = false)
    private UUID workerId;

    @Column(name = "valid_from", nullable = false)
    private LocalDate validFrom;

    @Column(name = "valid_until")
    private LocalDate validUntil;

    @Column(nullable = false)
    private String role = "worker";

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

    protected MembroSquadra() {
    }

    public MembroSquadra(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    public void aggiorna(UUID squadId, UUID workerId, LocalDate dal, LocalDate al, String ruolo, String utente,
                         Instant at) {
        this.squadId = squadId;
        this.workerId = workerId;
        this.validFrom = dal;
        this.validUntil = al;
        this.role = ruolo;
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Chiude il periodo (la persona esce dalla squadra dopo quel giorno). */
    public void chiudi(LocalDate al, String utente, Instant at) {
        this.validUntil = al;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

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

    /** I due periodi hanno almeno un giorno in comune (la fine vuota vale «senza fine»). */
    public boolean siSovrappone(LocalDate dal, LocalDate al) {
        boolean questoIniziaPrima = al == null || !validFrom.isAfter(al);
        boolean altroIniziaPrima = validUntil == null || !dal.isAfter(validUntil);
        return questoIniziaPrima && altroIniziaPrima;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getSquadId() { return squadId; }
    public UUID getWorkerId() { return workerId; }
    public LocalDate getValidFrom() { return validFrom; }
    public LocalDate getValidUntil() { return validUntil; }
    public String getRole() { return role; }
    public long getVersion() { return version; }
}
