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
 * Attrezzatura o mezzo (voce 1.16a): di proprietà (parco), a noleggio o acquistata per un cantiere. L'id è generato
 * dal client (UUID v7); la cancellazione è logica (ADR 0018).
 */
@Entity
@Table(name = "equipment")
public class Attrezzatura {

    static final String PROPRIETA = "owned";
    static final String GUASTA = "fault";
    static final String IN_ORDINE = "ok";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(nullable = false)
    private String name;

    private String category;

    @Column(nullable = false)
    private String origin = PROPRIETA;

    @Column(nullable = false)
    private boolean detailed;

    private String serial;

    @Column(name = "brand_model")
    private String brandModel;

    @Column(nullable = false)
    private int quantity = 1;

    @Column(name = "hourly_cost", nullable = false)
    private BigDecimal hourlyCost = BigDecimal.ZERO;

    @Column(nullable = false)
    private String condition = IN_ORDINE;

    @Column(name = "inspection_due")
    private LocalDate inspectionDue;

    @Column(name = "insurance_due")
    private LocalDate insuranceDue;

    @Column(name = "maintenance_due")
    private LocalDate maintenanceDue;

    @Column(name = "site_id")
    private UUID siteId;

    private String supplier;

    @Column(name = "rental_from")
    private LocalDate rentalFrom;

    @Column(name = "rental_to")
    private LocalDate rentalTo;

    @Column(name = "rental_rate")
    private BigDecimal rentalRate;

    @Column(name = "rental_rate_unit")
    private String rentalRateUnit;

    @Column(name = "returned_on")
    private LocalDate returnedOn;

    @Column(name = "purchase_date")
    private LocalDate purchaseDate;

    @Column(name = "purchase_price")
    private BigDecimal purchasePrice;

    @Column(name = "sold_on")
    private LocalDate soldOn;

    @Column(name = "sale_price")
    private BigDecimal salePrice;

    @Column(name = "sale_note")
    private String saleNote;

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

    protected Attrezzatura() {
    }

    public Attrezzatura(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /**
     * Scrive i dati. Chi non vede i costi non li manda: {@code conCosti = false} lascia quelli salvati. I campi che non
     * valgono per l'origine (noleggio per un'attrezzatura di proprietà, cantiere per il parco) si svuotano.
     */
    void aggiorna(AttrezzaturaDto.Input d, boolean conCosti, String utente, Instant at) {
        this.name = d.name().strip();
        this.category = vuotoANull(d.category());
        this.origin = d.origin();
        this.detailed = d.detailed();
        this.serial = vuotoANull(d.serial());
        this.brandModel = vuotoANull(d.brandModel());
        this.quantity = d.detailed() ? 1 : d.quantity();
        if (d.condition() != null) {
            this.condition = d.condition();
        }
        this.inspectionDue = d.inspectionDue();
        this.insuranceDue = d.insuranceDue();
        this.maintenanceDue = d.maintenanceDue();
        boolean proprieta = PROPRIETA.equals(d.origin());
        boolean noleggio = "rented".equals(d.origin());
        this.siteId = proprieta ? null : d.siteId();
        this.supplier = proprieta ? null : vuotoANull(d.supplier());
        this.rentalFrom = noleggio ? d.rentalFrom() : null;
        this.rentalTo = noleggio ? d.rentalTo() : null;
        this.returnedOn = noleggio ? d.returnedOn() : null;
        this.purchaseDate = "purchased".equals(d.origin()) ? d.purchaseDate() : null;
        this.soldOn = d.soldOn();
        this.saleNote = d.soldOn() == null ? null : vuotoANull(d.saleNote());
        if (conCosti) {
            this.hourlyCost = d.hourlyCost() == null ? BigDecimal.ZERO : d.hourlyCost();
            this.rentalRate = noleggio ? d.rentalRate() : null;
            this.rentalRateUnit = noleggio && d.rentalRate() != null
                    ? (d.rentalRateUnit() == null ? "day" : d.rentalRateUnit()) : null;
            this.purchasePrice = "purchased".equals(d.origin()) ? d.purchasePrice() : null;
            this.salePrice = d.soldOn() == null ? null : d.salePrice();
        } else if (!noleggio) {
            this.rentalRate = null;
            this.rentalRateUnit = null;
        }
        this.notes = vuotoANull(d.notes());
        this.deletedAt = null;
        segna(utente, at);
    }

    /** Stato del mezzo scritto da una segnalazione (aperta o chiusa). */
    void cambiaStato(String nuovo, String utente, Instant at) {
        if (!nuovo.equals(condition)) {
            this.condition = nuovo;
            segna(utente, at);
        }
    }

    /** «Prossima manutenzione» scritta insieme a una fattura di manutenzione (voce 1.16e). */
    void prossimaManutenzione(LocalDate data, String utente, Instant at) {
        if (data != null && !data.equals(maintenanceDue)) {
            this.maintenanceDue = data;
            segna(utente, at);
        }
    }

    /** Cancellazione logica, idempotente. */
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

    boolean isProprieta() {
        return PROPRIETA.equals(origin);
    }

    /** Fuori dagli elenchi attivi: venduta, o noleggio restituito. */
    boolean isDismessa() {
        return soldOn != null || returnedOn != null;
    }

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getCategory() { return category; }
    public String getOrigin() { return origin; }
    public boolean isDetailed() { return detailed; }
    public String getSerial() { return serial; }
    public String getBrandModel() { return brandModel; }
    public int getQuantity() { return quantity; }
    public BigDecimal getHourlyCost() { return hourlyCost; }
    public String getCondition() { return condition; }
    public LocalDate getInspectionDue() { return inspectionDue; }
    public LocalDate getInsuranceDue() { return insuranceDue; }
    public LocalDate getMaintenanceDue() { return maintenanceDue; }
    public UUID getSiteId() { return siteId; }
    public String getSupplier() { return supplier; }
    public LocalDate getRentalFrom() { return rentalFrom; }
    public LocalDate getRentalTo() { return rentalTo; }
    public BigDecimal getRentalRate() { return rentalRate; }
    public String getRentalRateUnit() { return rentalRateUnit; }
    public LocalDate getReturnedOn() { return returnedOn; }
    public LocalDate getPurchaseDate() { return purchaseDate; }
    public BigDecimal getPurchasePrice() { return purchasePrice; }
    public LocalDate getSoldOn() { return soldOn; }
    public BigDecimal getSalePrice() { return salePrice; }
    public String getSaleNote() { return saleNote; }
    public String getNotes() { return notes; }
    public long getVersion() { return version; }
}
