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
 * Rapportino di un cantiere in un giorno (voce 1.13a). Finché è aperto i presenti si calcolano dalle ore del giorno;
 * alla chiusura si fotografano in {@code snapshot}. La cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "daily_reports")
public class Rapportino {

    static final String APERTO = "open";
    static final String CHIUSO = "closed";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "report_date", nullable = false)
    private LocalDate reportDate;

    private String weather;

    private BigDecimal temperature;

    @Column(name = "weather_note")
    private String weatherNote;

    private String notes;

    @Column(nullable = false)
    private String status = APERTO;

    @Column(name = "closed_by")
    private String closedBy;

    @Column(name = "closed_at")
    private Instant closedAt;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private List<RapportinoDto.Gruppo> snapshot;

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

    protected Rapportino() {
    }

    public Rapportino(UUID id, UUID tenantId, UUID siteId, LocalDate reportDate, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.reportDate = reportDate;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /** Meteo e note; il controllo «chiuso → non si modifica» lo fa il servizio. */
    void scrivi(String meteo, BigDecimal temperatura, String notaMeteo, String note, String utente, Instant at) {
        this.weather = meteo;
        this.temperature = temperatura;
        this.weatherNote = vuotoANull(notaMeteo);
        this.notes = vuotoANull(note);
        tocca(utente, at);
    }

    /** Chiude e fotografa i presenti di questo momento. */
    void chiudi(List<RapportinoDto.Gruppo> presenti, String utente, Instant at) {
        this.status = CHIUSO;
        this.snapshot = List.copyOf(presenti);
        this.closedBy = utente;
        this.closedAt = at;
        tocca(utente, at);
    }

    /** Riapre: i presenti tornano a calcolarsi dalle ore. */
    void riapri(String utente, Instant at) {
        this.status = APERTO;
        this.snapshot = null;
        this.closedBy = null;
        this.closedAt = null;
        tocca(utente, at);
    }

    /** Tocca il rapportino quando cambia una sua lavorazione (versione e autore dell'ultima modifica). */
    void tocca(String utente, Instant at) {
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public boolean isClosed() {
        return CHIUSO.equals(status);
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getReportDate() { return reportDate; }
    public String getWeather() { return weather; }
    public BigDecimal getTemperature() { return temperature; }
    public String getWeatherNote() { return weatherNote; }
    public String getNotes() { return notes; }
    public String getStatus() { return status; }
    public String getClosedBy() { return closedBy; }
    public Instant getClosedAt() { return closedAt; }
    public List<RapportinoDto.Gruppo> getSnapshot() { return snapshot; }
    public long getVersion() { return version; }
    public Instant getUpdatedAt() { return updatedAt; }
}
