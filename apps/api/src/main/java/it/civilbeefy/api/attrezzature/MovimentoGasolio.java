package it.civilbeefy.api.attrezzature;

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
 * Movimento di una cisterna (voce 1.16d): carico di gasolio comprato ({@code load}) o rifornimento di un mezzo dalla
 * cisterna ({@code refuel}). Cisterna e tipo non cambiano dopo la creazione.
 */
@Entity
@Table(name = "fuel_movements")
public class MovimentoGasolio {

    static final String CARICO = "load";
    static final String RIFORNIMENTO = "refuel";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "tank_id", nullable = false)
    private UUID tankId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String kind;

    @Column(name = "movement_date", nullable = false)
    private LocalDate movementDate;

    @Column(nullable = false)
    private BigDecimal liters;

    @Column(name = "equipment_id")
    private UUID equipmentId;

    @Column(name = "hour_meter")
    private BigDecimal hourMeter;

    private String supplier;

    @Column(name = "unit_price")
    private BigDecimal unitPrice;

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

    protected MovimentoGasolio() {
    }

    MovimentoGasolio(UUID id, UUID tenantId, Cisterna cisterna, String kind, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.tankId = cisterna.getId();
        this.siteId = cisterna.getSiteId();
        this.kind = kind;
        this.createdBy = utente;
        this.createdAt = at;
    }

    /** Dati del movimento; il prezzo e il fornitore li tocca solo chi ha il permesso dei prezzi. */
    void aggiorna(MovimentoGasolioDto.Input input, boolean prezzi, String utente, Instant at) {
        this.movementDate = input.movementDate();
        this.liters = input.liters();
        boolean carico = isCarico();
        this.equipmentId = carico ? null : input.equipmentId();
        this.hourMeter = carico ? null : input.hourMeter();
        if (carico && prezzi) {
            this.unitPrice = input.unitPrice();
            this.supplier = testo(input.supplier());
        }
        this.notes = testo(input.notes());
        tocca(utente, at);
    }

    /** Litri, prezzo e fornitore di un carico (chi ha il permesso dei prezzi ma non tiene il registro). */
    void correggiCarico(MovimentoGasolioDto.Input input, String utente, Instant at) {
        this.liters = input.liters();
        this.unitPrice = input.unitPrice();
        this.supplier = testo(input.supplier());
        tocca(utente, at);
    }

    void markDeleted(String utente, Instant at) {
        if (deletedAt == null) {
            this.deletedAt = at;
            tocca(utente, at);
        }
    }

    private void tocca(String utente, Instant at) {
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    private static String testo(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    boolean isCarico() {
        return CARICO.equals(kind);
    }

    public UUID getId() { return id; }
    public UUID getTankId() { return tankId; }
    public UUID getSiteId() { return siteId; }
    public String getKind() { return kind; }
    public LocalDate getMovementDate() { return movementDate; }
    public BigDecimal getLiters() { return liters; }
    public UUID getEquipmentId() { return equipmentId; }
    public BigDecimal getHourMeter() { return hourMeter; }
    public String getSupplier() { return supplier; }
    public BigDecimal getUnitPrice() { return unitPrice; }
    public String getNotes() { return notes; }
    public String getUpdatedBy() { return updatedBy; }
    public long getVersion() { return version; }
}
