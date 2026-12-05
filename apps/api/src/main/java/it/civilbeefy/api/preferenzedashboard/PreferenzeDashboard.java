package it.civilbeefy.api.preferenzedashboard;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * Disposizione della Dashboard di un utente (voce 1.8b). L'id è generato dal client (UUID v7).
 * Un utente ha al più una riga attiva per tenant; la cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "dashboard_preferences")
public class PreferenzeDashboard {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    /** Claim {@code sub} del proprietario: le preferenze sono leggibili e scrivibili solo da lui. */
    @Column(name = "user_id", nullable = false)
    private String userId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> layout;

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

    protected PreferenzeDashboard() {
    }

    public PreferenzeDashboard(UUID id, UUID tenantId, String userId, Map<String, Object> layout, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.userId = userId;
        this.layout = layout;
        this.createdBy = userId;
        this.updatedBy = userId;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /** Sostituisce la disposizione; se il record era cancellato lo riattiva (upsert idempotente). */
    public void replace(Map<String, Object> layout, Instant at) {
        this.layout = layout;
        this.deletedAt = null;
        this.updatedBy = userId;
        this.updatedAt = at;
    }

    /** Cancellazione logica, idempotente. */
    public void markDeleted(Instant at) {
        if (deletedAt != null) {
            return;
        }
        this.deletedAt = at;
        this.updatedBy = userId;
        this.updatedAt = at;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() {
        return id;
    }

    public UUID getTenantId() {
        return tenantId;
    }

    public String getUserId() {
        return userId;
    }

    public Map<String, Object> getLayout() {
        return layout;
    }

    public long getVersion() {
        return version;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
