package it.civilbeefy.api.cantieri;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Calendario lavorativo di un cantiere (voce 1.10c). L'id coincide con quello del cantiere. */
@Entity
@Table(name = "site_calendars")
public class CalendarioCantiere {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "work_days", nullable = false, columnDefinition = "jsonb")
    private List<Integer> workDays = List.of(1, 2, 3, 4, 5);

    @Column(name = "national_holidays", nullable = false)
    private boolean nationalHolidays = true;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<ChiusuraCantiere> closures = List.of();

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

    protected CalendarioCantiere() {
    }

    public CalendarioCantiere(UUID siteId, UUID tenantId, String utente, Instant at) {
        this.id = siteId;
        this.siteId = siteId;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    public void aggiorna(CalendarioCantiereDto.Input i, String utente, Instant at) {
        this.workDays = i.workDays().stream().distinct().sorted().toList();
        this.nationalHolidays = i.nationalHolidays();
        this.closures = List.copyOf(i.closures() == null ? List.of() : i.closures());
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public UUID getSiteId() { return siteId; }
    public List<Integer> getWorkDays() { return workDays; }
    public boolean isNationalHolidays() { return nationalHolidays; }
    public List<ChiusuraCantiere> getClosures() { return closures; }
    public long getVersion() { return version; }
}
