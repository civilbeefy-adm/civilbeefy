package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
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
 * Documento della contabilità attiva verso il committente (voce 1.17c): SAL, fattura, lista in economia (collegata a un
 * SAL, regola 9), accordo bonario (chiude una o più riserve) o riserva. L'incasso vale per SAL, fatture e accordi.
 */
@Entity
@Table(name = "active_documents")
public class DocumentoAttivo {

    static final String SAL = "sal";
    static final String FATTURA = "invoice";
    static final String LISTA = "economy_list";
    static final String ACCORDO = "settlement";
    static final String RISERVA = "reserve";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(nullable = false)
    private String kind;

    @Column(nullable = false)
    private String number;

    @Column(name = "doc_date", nullable = false)
    private LocalDate docDate;

    @Column(nullable = false)
    private BigDecimal amount = BigDecimal.ZERO;

    @Column(name = "vat_rate")
    private BigDecimal vatRate;

    private String description;

    private String client;

    @Column(name = "sal_id")
    private UUID salId;

    @Column(name = "due_date")
    private LocalDate dueDate;

    @Column(nullable = false)
    private boolean collected;

    @Column(name = "collected_on")
    private LocalDate collectedOn;

    @Column(name = "requested_amount")
    private BigDecimal requestedAmount;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "settled_reserves", nullable = false, columnDefinition = "jsonb")
    private List<UUID> settledReserves = new ArrayList<>();

    @Column(name = "settled_amount")
    private BigDecimal settledAmount;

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

    protected DocumentoAttivo() {
    }

    DocumentoAttivo(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Scrive tutti i campi; {@code settledAmount} lo calcola il servizio dalle riserve chiuse. */
    void aggiorna(DocumentoAttivoDto.Input d, BigDecimal richiestoRiserveChiuse, String utente, Instant at) {
        this.siteId = d.siteId();
        this.kind = d.kind();
        this.number = d.number().strip();
        this.docDate = d.docDate();
        this.amount = d.amount() == null ? BigDecimal.ZERO : d.amount();
        this.vatRate = d.vatRate();
        this.description = testo(d.description());
        this.client = testo(d.client());
        this.salId = d.salId();
        this.dueDate = d.dueDate();
        this.collected = d.collectedOn() != null;
        this.collectedOn = d.collectedOn();
        this.requestedAmount = d.requestedAmount();
        this.settledReserves = new ArrayList<>(d.settledReserves());
        this.settledAmount = richiestoRiserveChiuse;
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void markDeleted(String utente, Instant at) {
        if (deletedAt == null) {
            this.deletedAt = at;
            this.updatedBy = utente;
            this.updatedAt = at;
        }
    }

    private static String testo(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public String getKind() { return kind; }
    public String getNumber() { return number; }
    public LocalDate getDocDate() { return docDate; }
    public BigDecimal getAmount() { return amount; }
    public BigDecimal getVatRate() { return vatRate; }
    public String getDescription() { return description; }
    public String getClient() { return client; }
    public UUID getSalId() { return salId; }
    public LocalDate getDueDate() { return dueDate; }
    public boolean isCollected() { return collected; }
    public LocalDate getCollectedOn() { return collectedOn; }
    public BigDecimal getRequestedAmount() { return requestedAmount; }
    public List<UUID> getSettledReserves() { return settledReserves == null ? List.of() : settledReserves; }
    public BigDecimal getSettledAmount() { return settledAmount; }
    public long getVersion() { return version; }
}
