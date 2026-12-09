package it.civilbeefy.api.materiali;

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
 * Movimento di materiale in un cantiere. I carichi ({@code in}) li scrive solo il servizio dei DDT alla conferma;
 * modificando il DDT si cancellano (logicamente) e si ricreano, non si sommano.
 */
@Entity
@Table(name = "material_movements")
public class Movimento {

    static final String CARICO = "in";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "material_id", nullable = false)
    private UUID materialId;

    @Column(nullable = false)
    private String kind;

    @Column(nullable = false)
    private BigDecimal quantity;

    @Column(name = "unit_price")
    private BigDecimal unitPrice;

    @Column(name = "wbs_task_id")
    private UUID wbsTaskId;

    @Column(name = "delivery_note_id")
    private UUID deliveryNoteId;

    @Column(name = "movement_date", nullable = false)
    private LocalDate movementDate;

    private String note;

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

    protected Movimento() {
    }

    /** Carico da una riga di un DDT confermato. */
    static Movimento carico(UUID tenantId, Ddt ddt, UUID materialId, BigDecimal quantita, BigDecimal prezzo,
                            UUID wbs, LocalDate data, String utente, Instant at) {
        Movimento m = new Movimento();
        m.id = UUID.randomUUID();
        m.tenantId = tenantId;
        m.siteId = ddt.getSiteId();
        m.materialId = materialId;
        m.kind = CARICO;
        m.quantity = quantita;
        m.unitPrice = prezzo;
        m.wbsTaskId = wbs;
        m.deliveryNoteId = ddt.getId();
        m.movementDate = data;
        m.createdBy = utente;
        m.updatedBy = utente;
        m.createdAt = at;
        m.updatedAt = at;
        return m;
    }

    void cancella(String utente, Instant at) {
        this.deletedAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public UUID getMaterialId() { return materialId; }
    public String getKind() { return kind; }
    public BigDecimal getQuantity() { return quantity; }
    public BigDecimal getUnitPrice() { return unitPrice; }
    public UUID getWbsTaskId() { return wbsTaskId; }
    public UUID getDeliveryNoteId() { return deliveryNoteId; }
    public LocalDate getMovementDate() { return movementDate; }
}
