package it.civilbeefy.api.maestranze;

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
 * Ore di una persona su un cantiere in un giorno (voci 1.12b-c). I campi dell'operaio e quelli del capocantiere
 * sono separati, così nessuno sovrascrive l'altro; la cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "work_hours")
public class OraLavoro {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "worker_id", nullable = false)
    private UUID workerId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "work_date", nullable = false)
    private LocalDate workDate;

    @Column(name = "worker_hours")
    private BigDecimal workerHours;

    @Column(name = "worker_activity")
    private String workerActivity;

    @Column(name = "worker_sent_at")
    private Instant workerSentAt;

    @Column(name = "manager_hours")
    private BigDecimal managerHours;

    @Column(name = "manager_activity")
    private String managerActivity;

    @Column(name = "cig_hours", nullable = false)
    private BigDecimal cigHours = BigDecimal.ZERO;

    @Column(name = "confirmed_by")
    private String confirmedBy;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Column(name = "entered_by")
    private String enteredBy;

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

    protected OraLavoro() {
    }

    public OraLavoro(UUID id, UUID tenantId, UUID workerId, UUID siteId, LocalDate workDate, String utente,
                     Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.workerId = workerId;
        this.siteId = siteId;
        this.workDate = workDate;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /** Ore e lavorazione dell'operaio (scritte da lui o dal suo caposquadra); {@code invia} le manda al capocantiere. */
    void scriviOperaio(BigDecimal ore, String attivita, boolean invia, String utente, Instant at) {
        this.workerHours = ore;
        this.workerActivity = vuotoANull(attivita);
        this.workerSentAt = invia ? at : null;
        tocca(utente, at);
    }

    /** Correzione e conferma del capocantiere; le ore di cassa integrazione sono solo conteggiate. */
    void scriviCapocantiere(BigDecimal ore, String attivita, BigDecimal cig, boolean conferma, String utente,
                            Instant at) {
        this.managerHours = ore;
        this.managerActivity = vuotoANull(attivita);
        this.cigHours = cig == null ? BigDecimal.ZERO : cig;
        if (conferma && confirmedAt == null) {
            this.confirmedAt = at;
            this.confirmedBy = utente;
        } else if (!conferma) {
            this.confirmedAt = null;
            this.confirmedBy = null;
        }
        tocca(utente, at);
    }

    private void tocca(String utente, Instant at) {
        this.deletedAt = null;
        this.enteredBy = utente;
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

    /** Ore che contano: quelle del capocantiere se ci sono, altrimenti quelle dell'operaio. */
    public BigDecimal oreEffettive() {
        return managerHours != null ? managerHours : workerHours;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public boolean isConfirmed() {
        return confirmedAt != null;
    }

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getWorkerId() { return workerId; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getWorkDate() { return workDate; }
    public BigDecimal getWorkerHours() { return workerHours; }
    public String getWorkerActivity() { return workerActivity; }
    public Instant getWorkerSentAt() { return workerSentAt; }
    public BigDecimal getManagerHours() { return managerHours; }
    public String getManagerActivity() { return managerActivity; }
    public BigDecimal getCigHours() { return cigHours; }
    public String getConfirmedBy() { return confirmedBy; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public String getEnteredBy() { return enteredBy; }
    public long getVersion() { return version; }
}
