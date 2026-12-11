package it.civilbeefy.api.rapportini;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Esito di un compito mandato da chi lavora (voce 1.13c): fatto o non fatto, con una nota. Una riga per compito e
 * persona; per i compiti di squadra la persona è il caposquadra (decisione di Alex, domanda L2).
 */
@Entity
@Table(name = "todo_task_outcomes")
public class EsitoCompito {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "task_id", nullable = false)
    private UUID taskId;

    @Column(name = "worker_id", nullable = false)
    private UUID workerId;

    @Column(nullable = false)
    private boolean done;

    private String note;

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

    protected EsitoCompito() {
    }

    EsitoCompito(UUID id, UUID tenantId, UUID taskId, UUID workerId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.taskId = taskId;
        this.workerId = workerId;
        this.createdBy = utente;
        this.createdAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void scrivi(boolean fatto, String nota, String utente, Instant at) {
        this.done = fatto;
        this.note = nota == null || nota.isBlank() ? null : nota.strip();
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getTaskId() { return taskId; }
    public UUID getWorkerId() { return workerId; }
    public boolean isDone() { return done; }
    public String getNote() { return note; }
    public String getCreatedBy() { return createdBy; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
}
