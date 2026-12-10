package it.civilbeefy.api.rapportini;

import java.math.BigDecimal;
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
 * Compito della lista da fare (voce 1.13c): un lavoro di un cantiere per un giorno, assegnato a persone e squadre
 * ({@code assigned}) oppure mandato dal Manager al capocantiere perché lo giri ({@code to_site_manager}).
 */
@Entity
@Table(name = "todo_tasks")
public class Compito {

    static final String AL_CAPOCANTIERE = "to_site_manager";
    static final String ASSEGNATO = "assigned";
    static final String APERTO = "open";
    static final String FATTO = "done";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String title;

    private String details;

    @Column(name = "due_date", nullable = false)
    private LocalDate dueDate;

    private BigDecimal latitude;

    private BigDecimal longitude;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "assignee_workers", columnDefinition = "jsonb", nullable = false)
    private List<UUID> assigneeWorkers = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "assignee_teams", columnDefinition = "jsonb", nullable = false)
    private List<UUID> assigneeTeams = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "equipment_ids", columnDefinition = "jsonb", nullable = false)
    private List<UUID> equipmentIds = List.of();

    @Column(nullable = false)
    private String stage = ASSEGNATO;

    @Column(nullable = false)
    private String status = APERTO;

    @Column(name = "done_by")
    private String doneBy;

    @Column(name = "done_at")
    private Instant doneAt;

    @Column(name = "forwarded_from")
    private UUID forwardedFrom;

    @Column(name = "created_by_name")
    private String createdByName;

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

    protected Compito() {
    }

    Compito(UUID id, UUID tenantId, UUID siteId, String stage, UUID forwardedFrom, String utente, String nome,
            Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.stage = stage;
        this.forwardedFrom = forwardedFrom;
        this.createdBy = utente;
        this.createdByName = nome;
        this.createdAt = at;
        segna(utente, at);
    }

    void scrivi(CompitoDto.Input i, String utente, Instant at) {
        this.title = i.title().strip();
        this.details = i.details() == null || i.details().isBlank() ? null : i.details().strip();
        this.dueDate = i.dueDate();
        this.latitude = i.latitude();
        this.longitude = i.longitude();
        this.assigneeWorkers = List.copyOf(i.assigneeWorkers());
        this.assigneeTeams = List.copyOf(i.assigneeTeams());
        this.equipmentIds = List.copyOf(i.equipmentIds());
        segna(utente, at);
    }

    /** «Segna come fatto» / «Segna come da fare»: chi e quando, tolti alla riapertura. */
    void stato(String nuovo, String utente, Instant at) {
        if (FATTO.equals(nuovo) && !FATTO.equals(status)) {
            this.doneBy = utente;
            this.doneAt = at;
        } else if (APERTO.equals(nuovo)) {
            this.doneBy = null;
            this.doneAt = null;
        }
        this.status = nuovo;
        segna(utente, at);
    }

    void markDeleted(String utente, Instant at) {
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
    public UUID getSiteId() { return siteId; }
    public String getTitle() { return title; }
    public String getDetails() { return details; }
    public LocalDate getDueDate() { return dueDate; }
    public BigDecimal getLatitude() { return latitude; }
    public BigDecimal getLongitude() { return longitude; }
    public List<UUID> getAssigneeWorkers() { return assigneeWorkers; }
    public List<UUID> getAssigneeTeams() { return assigneeTeams; }
    public List<UUID> getEquipmentIds() { return equipmentIds; }
    public String getStage() { return stage; }
    public String getStatus() { return status; }
    public String getDoneBy() { return doneBy; }
    public Instant getDoneAt() { return doneAt; }
    public UUID getForwardedFrom() { return forwardedFrom; }
    public String getCreatedBy() { return createdBy; }
    public String getCreatedByName() { return createdByName; }
    public Instant getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
