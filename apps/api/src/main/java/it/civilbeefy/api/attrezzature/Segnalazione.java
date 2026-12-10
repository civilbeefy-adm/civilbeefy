package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Segnalazione di un guasto, di una manutenzione da fare o di un intervento da richiedere su un'attrezzatura (voce
 * 1.16b). La apre chi lavora in cantiere; la prende in carico e la chiude, con l'esito, chi gestisce le segnalazioni.
 */
@Entity
@Table(name = "equipment_reports")
public class Segnalazione {

    static final String APERTA = "open";
    static final String IN_CARICO = "taken";
    static final String CHIUSA = "closed";
    static final String GUASTO = "fault";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "equipment_id", nullable = false)
    private UUID equipmentId;

    @Column(name = "site_id")
    private UUID siteId;

    @Column(nullable = false)
    private String kind = GUASTO;

    @Column(nullable = false)
    private String description;

    @Column(nullable = false)
    private String status = APERTA;

    @Column(name = "reported_by", nullable = false)
    private String reportedBy;

    @Column(name = "reported_by_name")
    private String reportedByName;

    @Column(name = "taken_by")
    private String takenBy;

    @Column(name = "taken_at")
    private Instant takenAt;

    @Column(name = "closed_by")
    private String closedBy;

    @Column(name = "closed_at")
    private Instant closedAt;

    private String outcome;

    private BigDecimal cost;

    @Column(name = "condition_after")
    private String conditionAfter;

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

    protected Segnalazione() {
    }

    Segnalazione(UUID id, UUID tenantId, UUID equipmentId, UUID siteId, String utente, String nome, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.equipmentId = equipmentId;
        this.siteId = siteId;
        this.reportedBy = utente;
        this.reportedByName = nome;
        this.createdBy = utente;
        this.createdAt = at;
        segna(utente, at);
    }

    /** Descrizione e tipo: li cambia chi l'ha aperta (finché è aperta) o chi gestisce le segnalazioni. */
    void descrivi(String tipo, String descrizione, String utente, Instant at) {
        this.kind = tipo;
        this.description = descrizione.strip();
        segna(utente, at);
    }

    /** Cambio di stato con chi e quando; riaprire toglie la chiusura. */
    void gestisci(String nuovoStato, String esito, BigDecimal costo, boolean conCosti, String statoMezzo,
                  String utente, Instant at) {
        if ((!IN_CARICO.equals(status) && IN_CARICO.equals(nuovoStato)) || (takenBy == null && CHIUSA.equals(nuovoStato))) {
            this.takenBy = utente;
            this.takenAt = at;
        }
        if (CHIUSA.equals(nuovoStato) && !CHIUSA.equals(status)) {
            this.closedBy = utente;
            this.closedAt = at;
        }
        if (!CHIUSA.equals(nuovoStato)) {
            this.closedBy = null;
            this.closedAt = null;
        }
        if (APERTA.equals(nuovoStato)) {
            this.takenBy = null;
            this.takenAt = null;
        }
        this.status = nuovoStato;
        this.outcome = esito == null || esito.isBlank() ? null : esito.strip();
        this.conditionAfter = CHIUSA.equals(nuovoStato) ? (statoMezzo == null ? Attrezzatura.IN_ORDINE : statoMezzo)
                : null;
        if (conCosti) {
            this.cost = costo;
        }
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

    boolean isAperta() {
        return !CHIUSA.equals(status);
    }

    public UUID getId() { return id; }
    public UUID getEquipmentId() { return equipmentId; }
    public UUID getSiteId() { return siteId; }
    public String getKind() { return kind; }
    public String getDescription() { return description; }
    public String getStatus() { return status; }
    public String getReportedBy() { return reportedBy; }
    public String getReportedByName() { return reportedByName; }
    public String getTakenBy() { return takenBy; }
    public Instant getTakenAt() { return takenAt; }
    public String getClosedBy() { return closedBy; }
    public Instant getClosedAt() { return closedAt; }
    public String getOutcome() { return outcome; }
    public BigDecimal getCost() { return cost; }
    public String getConditionAfter() { return conditionAfter; }
    public Instant getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
