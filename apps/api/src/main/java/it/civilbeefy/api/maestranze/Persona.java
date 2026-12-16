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
 * Persona dell'elenco personale (voce 1.12a): dipendente della ditta, di un subappaltatore o a cottimo. L'id è
 * generato dal client (UUID v7); la cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "workers")
public class Persona {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(nullable = false)
    private String kind = "company";

    @Column(name = "first_name", nullable = false)
    private String firstName;

    @Column(name = "last_name", nullable = false)
    private String lastName;

    private String qualification;

    @Column(name = "company_name")
    private String companyName;

    @Column(name = "hourly_cost", nullable = false)
    private BigDecimal hourlyCost = BigDecimal.ZERO;

    private String phone;
    private String email;

    @Column(nullable = false)
    private boolean active = true;

    @Column(name = "site_id")
    private UUID siteId;

    @Column(name = "site_from")
    private LocalDate siteFrom;

    @Column(name = "site_until")
    private LocalDate siteUntil;

    @Column(name = "team_leader", nullable = false)
    private boolean teamLeader;

    @Column(name = "team_leader_id")
    private UUID teamLeaderId;

    @Column(name = "user_id")
    private String userId;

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

    protected Persona() {
    }

    public Persona(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    public void aggiorna(PersonaDto.Input d, String utente, Instant at) {
        this.kind = d.kind();
        this.firstName = d.firstName().strip();
        this.lastName = d.lastName().strip();
        this.qualification = vuotoANull(d.qualification());
        // La ditta ha senso solo per subappalto e cottimo: per un dipendente resta vuota.
        this.companyName = "company".equals(d.kind()) ? null : vuotoANull(d.companyName());
        this.hourlyCost = d.hourlyCost();
        this.phone = vuotoANull(d.phone());
        this.email = vuotoANull(d.email());
        this.active = d.active();
        // Una persona non attiva non è impegnata su nessun cantiere.
        this.siteId = d.active() ? d.siteId() : null;
        // Le date dell'impegno hanno senso solo con un cantiere.
        this.siteFrom = this.siteId == null ? null : d.siteFrom();
        this.siteUntil = this.siteId == null ? null : d.siteUntil();
        this.teamLeader = d.teamLeader();
        this.teamLeaderId = d.teamLeaderId();
        this.userId = vuotoANull(d.userId());
        this.notes = vuotoANull(d.notes());
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Collega l'utente a una scheda che non ne ha (invito con la stessa email, voce 1.12f). Il resto non cambia. */
    public void collegaUtente(String userId, String utente, Instant at) {
        this.userId = userId;
        this.updatedBy = utente;
        this.updatedAt = at;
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

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public String getKind() { return kind; }
    public String getFirstName() { return firstName; }
    public String getLastName() { return lastName; }
    public String getQualification() { return qualification; }
    public String getCompanyName() { return companyName; }
    public BigDecimal getHourlyCost() { return hourlyCost; }
    public String getPhone() { return phone; }
    public String getEmail() { return email; }
    public boolean isActive() { return active; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getSiteFrom() { return siteFrom; }
    public LocalDate getSiteUntil() { return siteUntil; }
    public boolean isTeamLeader() { return teamLeader; }
    public UUID getTeamLeaderId() { return teamLeaderId; }
    public String getUserId() { return userId; }
    public String getNotes() { return notes; }
    public long getVersion() { return version; }
}
