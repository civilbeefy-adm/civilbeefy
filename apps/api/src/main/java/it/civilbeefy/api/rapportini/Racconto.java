package it.civilbeefy.api.rapportini;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * Racconto del capocantiere per il rapportino (voce 1.13b): registrato a voce (audio allegato, trascritto dall'IA) o
 * scritto, poi smistato tra squadre e ditte. Vedi V24 per gli stati.
 */
@Entity
@Table(name = "daily_report_dictations")
public class Racconto {

    static final String REGISTRATO = "recorded";
    static final String IN_TRASCRIZIONE = "transcribing";
    static final String PRONTO = "ready";
    static final String SMISTATO = "sorted";
    static final String NON_RIUSCITO = "failed";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "report_id", nullable = false)
    private UUID reportId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "report_date", nullable = false)
    private LocalDate reportDate;

    @Column(name = "has_audio", nullable = false)
    private boolean hasAudio;

    @Column(name = "duration_seconds")
    private Integer durationSeconds;

    private String text;

    @Column(nullable = false)
    private String status = PRONTO;

    private String error;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private RaccontoDto.Proposta proposal;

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

    protected Racconto() {
    }

    Racconto(UUID id, UUID tenantId, UUID reportId, UUID siteId, LocalDate reportDate, boolean hasAudio,
             Integer durationSeconds, String utente, String nome, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.reportId = reportId;
        this.siteId = siteId;
        this.reportDate = reportDate;
        this.hasAudio = hasAudio;
        this.durationSeconds = durationSeconds;
        this.status = hasAudio ? REGISTRATO : PRONTO;
        this.createdBy = utente;
        this.createdByName = nome;
        this.createdAt = at;
        segna(utente, at);
    }

    /** Testo scritto o corretto a mano: il racconto è pronto da smistare (o resta smistato). */
    void scrivi(String testo, String utente, Instant at) {
        this.text = testo == null || testo.isBlank() ? null : testo.strip();
        if (this.text != null && !SMISTATO.equals(status)) {
            this.status = PRONTO;
            this.error = null;
        }
        segna(utente, at);
    }

    /** Trascrizione arrivata: scrive il testo solo se nessuno l'ha già scritto a mano. */
    void trascritto(String testo, Instant at) {
        if (this.text == null) {
            this.text = testo;
        }
        this.status = PRONTO;
        this.error = null;
        this.updatedAt = at;
    }

    void proposta(String testo, RaccontoDto.Proposta p, String utente, Instant at) {
        this.text = testo;
        this.proposal = p;
        segna(utente, at);
    }

    void smistato(String utente, Instant at) {
        this.status = SMISTATO;
        segna(utente, at);
    }

    /** Alla chiusura del rapportino l'audio si cancella e resta il testo (domanda V2). */
    void senzaAudio(String utente, Instant at) {
        this.hasAudio = false;
        if (REGISTRATO.equals(status) || IN_TRASCRIZIONE.equals(status)
                || (NON_RIUSCITO.equals(status) && text == null)) {
            this.status = NON_RIUSCITO;
            this.error = "Audio cancellato alla chiusura del rapportino prima della trascrizione";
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

    public UUID getId() { return id; }
    public UUID getReportId() { return reportId; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getReportDate() { return reportDate; }
    public boolean isHasAudio() { return hasAudio; }
    public Integer getDurationSeconds() { return durationSeconds; }
    public String getText() { return text; }
    public String getStatus() { return status; }
    public String getError() { return error; }
    public RaccontoDto.Proposta getProposal() { return proposal; }
    public String getCreatedBy() { return createdBy; }
    public String getCreatedByName() { return createdByName; }
    public Instant getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
