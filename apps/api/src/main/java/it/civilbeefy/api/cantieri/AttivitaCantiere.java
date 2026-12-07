package it.civilbeefy.api.cantieri;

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

/** Attività del cronoprogramma (Gantt) di un cantiere, voce 1.10. Cancellazione logica (ADR 0018). */
@Entity
@Table(name = "site_tasks")
public class AttivitaCantiere {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String name;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date", nullable = false)
    private LocalDate endDate;

    @Column(nullable = false)
    private int progress;

    @Column(name = "parent_id")
    private UUID parentId;

    @Column(nullable = false)
    private boolean milestone;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    private String color;

    private String assignee;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Collegamento> links = List.of();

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

    protected AttivitaCantiere() {
    }

    public AttivitaCantiere(UUID id, UUID tenantId, UUID siteId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    public void aggiorna(AttivitaCantiereDto.Input i, String utente, Instant at) {
        this.name = i.name().strip();
        this.startDate = i.startDate();
        this.endDate = i.endDate();
        this.progress = i.progress();
        this.parentId = i.parentId();
        this.milestone = i.milestone();
        this.sortOrder = i.sortOrder();
        this.color = i.color();
        this.assignee = i.assignee() == null || i.assignee().isBlank() ? null : i.assignee().strip();
        this.links = i.links() == null ? List.of() : List.copyOf(i.links());
        this.notes = i.notes();
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Date e avanzamento di un raggruppamento: derivati dalle attività figlie, mai scelti dall'utente. */
    public boolean impostaDerivati(LocalDate inizio, LocalDate fine, int avanzamento, String utente, Instant at) {
        if (inizio.equals(startDate) && fine.equals(endDate) && avanzamento == progress) {
            return false;
        }
        this.startDate = inizio;
        this.endDate = fine;
        this.progress = avanzamento;
        this.updatedBy = utente;
        this.updatedAt = at;
        return true;
    }

    /** Toglie i collegamenti verso attività cancellate. */
    public boolean rimuoviCollegamenti(java.util.Set<UUID> cancellate, String utente, Instant at) {
        List<Collegamento> restanti = links.stream().filter(l -> !cancellate.contains(l.id())).toList();
        if (restanti.size() == links.size()) {
            return false;
        }
        this.links = restanti;
        this.updatedBy = utente;
        this.updatedAt = at;
        return true;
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
    public UUID getSiteId() { return siteId; }
    public String getName() { return name; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public int getProgress() { return progress; }
    public UUID getParentId() { return parentId; }
    public boolean isMilestone() { return milestone; }
    public int getSortOrder() { return sortOrder; }
    public String getColor() { return color; }
    public String getAssignee() { return assignee; }
    public List<Collegamento> getLinks() { return links; }
    public String getNotes() { return notes; }
    public long getVersion() { return version; }
}
