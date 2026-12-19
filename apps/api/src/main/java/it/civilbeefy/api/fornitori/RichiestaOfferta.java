package it.civilbeefy.api.fornitori;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * Richiesta di offerta del capocantiere (voce 1.18b): sei passi più due uscite. Righe, aziende interpellate e offerte
 * stanno in colonne JSONB scritte sempre insieme alla richiesta (come le righe dei DDT). Le regole su chi passa a quale
 * stato stanno in {@link RichiestaOffertaService}. Cancellazione logica.
 */
@Entity
@Table(name = "quote_requests")
public class RichiestaOfferta {

    static final String INVIATA = "sent";
    static final String PRESA = "taken";
    static final String CHIESTE = "requested";
    static final String RICEVUTE = "received";
    static final String ORDINATA = "ordered";
    static final String ARRIVATA = "arrived";
    static final String RESPINTA = "rejected";
    static final String ANNULLATA = "cancelled";

    /** I passi in cui l'ufficio lavora la richiesta prima dell'ordine. */
    static final List<String> PRIMA_DELL_ORDINE = List.of(INVIATA, PRESA, CHIESTE, RICEVUTE);
    static final Set<String> USCITE = Set.of(RESPINTA, ANNULLATA);

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String code;

    @Column(nullable = false)
    private String description;

    @Column(nullable = false)
    private String category;

    @Column(name = "needed_by")
    private LocalDate neededBy;

    @Column(nullable = false)
    private String urgency = "normal";

    private String notes;

    @Column(name = "suggested_supplier")
    private String suggestedSupplier;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<RichiestaOffertaDto.Riga> lines = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<RichiestaOffertaDto.Azienda> suppliers = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private List<RichiestaOffertaDto.Offerta> offers = List.of();

    @Column(nullable = false)
    private String status = INVIATA;

    @Column(name = "previous_status")
    private String previousStatus;

    @Column(name = "rejection_reason")
    private String rejectionReason;

    @Column(name = "chosen_offer_id")
    private UUID chosenOfferId;

    @Column(name = "chosen_supplier")
    private String chosenSupplier;

    @Column(name = "chosen_supplier_id")
    private UUID chosenSupplierId;

    @Column(name = "ordered_on")
    private LocalDate orderedOn;

    @Column(name = "expected_delivery")
    private LocalDate expectedDelivery;

    @Column(name = "arrived_on")
    private LocalDate arrivedOn;

    @Column(name = "requested_by", nullable = false)
    private String requestedBy;

    @Column(name = "requested_by_name")
    private String requestedByName;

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

    protected RichiestaOfferta() {
    }

    RichiestaOfferta(UUID id, UUID tenantId, UUID siteId, String code, String utente, String nome, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.siteId = siteId;
        this.code = code;
        this.requestedBy = utente;
        this.requestedByName = nome;
        this.createdBy = utente;
        this.createdAt = at;
        segna(utente, at);
    }

    /** Cosa serve: lo scrive il richiedente finché la richiesta è inviata, o l'ufficio. */
    void descrivi(RichiestaOffertaDto.Input in, String utente, Instant at) {
        this.description = in.description().strip();
        this.category = in.category();
        this.neededBy = in.neededBy();
        this.urgency = in.urgency() == null ? "normal" : in.urgency();
        this.notes = vuotoANull(in.notes());
        this.suggestedSupplier = vuotoANull(in.suggestedSupplier());
        this.lines = List.copyOf(in.lines());
        segna(utente, at);
    }

    /** Aziende interpellate e offerte ricevute: le scrive l'ufficio. */
    void lavora(List<RichiestaOffertaDto.Azienda> aziende, List<RichiestaOffertaDto.Offerta> offerte, String utente,
                Instant at) {
        this.suppliers = List.copyOf(aziende);
        this.offers = List.copyOf(offerte);
        segna(utente, at);
    }

    /** Passaggio di stato già controllato dal servizio. */
    void passaA(String nuovo, String utente, Instant at) {
        if (USCITE.contains(nuovo) && !USCITE.contains(status)) {
            this.previousStatus = status;
        }
        if (!USCITE.contains(nuovo)) {
            this.previousStatus = null;
            this.rejectionReason = null;
        }
        if (PRIMA_DELL_ORDINE.contains(nuovo)) {
            this.chosenOfferId = null;
            this.chosenSupplier = null;
            this.chosenSupplierId = null;
            this.orderedOn = null;
            this.expectedDelivery = null;
        }
        if (!ARRIVATA.equals(nuovo)) {
            this.arrivedOn = null;
        }
        this.status = nuovo;
        segna(utente, at);
    }

    void respingi(String motivo) {
        this.rejectionReason = motivo.strip();
    }

    void ordina(RichiestaOffertaDto.Offerta offerta, UUID fornitoreId, LocalDate oggi, LocalDate consegna) {
        this.chosenOfferId = offerta.id();
        this.chosenSupplier = offerta.supplierName().strip();
        this.chosenSupplierId = fornitoreId;
        this.orderedOn = oggi;
        this.expectedDelivery = consegna != null ? consegna : offerta.deliveryDate();
    }

    void consegna(LocalDate prevista) {
        this.expectedDelivery = prevista;
    }

    void arriva(LocalDate giorno) {
        this.arrivedOn = giorno;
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

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public String getCode() { return code; }
    public String getDescription() { return description; }
    public String getCategory() { return category; }
    public LocalDate getNeededBy() { return neededBy; }
    public String getUrgency() { return urgency; }
    public String getNotes() { return notes; }
    public String getSuggestedSupplier() { return suggestedSupplier; }
    public List<RichiestaOffertaDto.Riga> getLines() { return lines; }
    public List<RichiestaOffertaDto.Azienda> getSuppliers() { return suppliers; }
    public List<RichiestaOffertaDto.Offerta> getOffers() { return offers; }
    public String getStatus() { return status; }
    public String getPreviousStatus() { return previousStatus; }
    public String getRejectionReason() { return rejectionReason; }
    public UUID getChosenOfferId() { return chosenOfferId; }
    public String getChosenSupplier() { return chosenSupplier; }
    public UUID getChosenSupplierId() { return chosenSupplierId; }
    public LocalDate getOrderedOn() { return orderedOn; }
    public LocalDate getExpectedDelivery() { return expectedDelivery; }
    public LocalDate getArrivedOn() { return arrivedOn; }
    public String getRequestedBy() { return requestedBy; }
    public String getRequestedByName() { return requestedByName; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
}
