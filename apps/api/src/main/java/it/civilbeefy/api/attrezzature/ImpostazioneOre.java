package it.civilbeefy.api.attrezzature;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Come si segnano le ore dei mezzi su un cantiere (voce 1.16l): ogni giorno, a settimana o al mese. L'id coincide con
 * quello del cantiere, come il calendario lavorativo.
 */
@Entity
@Table(name = "equipment_hours_settings")
public class ImpostazioneOre {

    /** Ogni giorno: il modo predefinito, quello di prima della voce 1.16l. */
    static final String GIORNALIERO = "daily";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String mode = GIORNALIERO;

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

    protected ImpostazioneOre() {
    }

    ImpostazioneOre(UUID siteId, UUID tenantId, String utente, Instant at) {
        this.id = siteId;
        this.siteId = siteId;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    void aggiorna(String nuovoModo, String utente, Instant at) {
        this.mode = nuovoModo;
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public UUID getSiteId() { return siteId; }
    public String getMode() { return mode; }
    public long getVersion() { return version; }
}
