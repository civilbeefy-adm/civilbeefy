package it.civilbeefy.api.cantieri;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Cantiere di un'azienda (voce 1.9). L'id è generato dal client (UUID v7); la cancellazione è logica (ADR 0018). */
@Entity
@Table(name = "sites")
public class Cantiere {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(nullable = false)
    private String code;

    @Column(nullable = false)
    private String name;

    private String client;
    private String cig;
    private String cup;
    private String address;

    @Column(nullable = false)
    private BigDecimal amount = BigDecimal.ZERO;

    @Column(name = "bid_cost", nullable = false)
    private BigDecimal bidCost = BigDecimal.ZERO;

    @Column(name = "delivery_date")
    private LocalDate deliveryDate;

    @Column(name = "end_date")
    private LocalDate endDate;

    @Column(nullable = false)
    private String status = "running";

    @Column(nullable = false)
    private int progress;

    @Column(name = "manager_id")
    private String managerId;

    @Column(name = "costs_manual", nullable = false)
    private BigDecimal costsManual = BigDecimal.ZERO;

    @Column(name = "invoiced_manual", nullable = false)
    private BigDecimal invoicedManual = BigDecimal.ZERO;

    @Column(name = "collected_manual", nullable = false)
    private BigDecimal collectedManual = BigDecimal.ZERO;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> thresholds = Map.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> appointments = Map.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Map<String, Object>> contacts = List.of();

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

    protected Cantiere() {
    }

    public Cantiere(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.updatedBy = utente;
        this.createdAt = at;
        this.updatedAt = at;
    }

    /** Sezione «Dati e semaforo»: anagrafica, importi, soglie e andamento. */
    public void aggiornaDati(CantiereDto.Dati d) {
        this.code = d.code() == null ? "" : d.code().strip();
        this.name = d.name().strip();
        this.client = d.client();
        this.cig = d.cig();
        this.cup = d.cup();
        this.address = d.address();
        this.amount = d.amount();
        this.bidCost = d.bidCost();
        this.deliveryDate = d.deliveryDate();
        this.endDate = d.endDate();
        this.status = d.status();
        this.progress = d.progress();
        this.managerId = d.managerId();
        this.costsManual = d.costsManual();
        this.invoicedManual = d.invoicedManual();
        this.collectedManual = d.collectedManual();
        this.thresholds = d.thresholds();
    }

    public void impostaResponsabile(String utente) {
        this.managerId = utente;
    }

    public void aggiornaNomine(Map<String, Object> nomine) {
        this.appointments = nomine;
    }

    public void aggiornaContatti(List<Map<String, Object>> contatti) {
        this.contacts = contatti;
    }

    /** Riattiva un cantiere cancellato (upsert idempotente) e registra chi e quando. */
    public void tocca(String utente, Instant at) {
        this.deletedAt = null;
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

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public String getCode() { return code; }
    public String getName() { return name; }
    public String getClient() { return client; }
    public String getCig() { return cig; }
    public String getCup() { return cup; }
    public String getAddress() { return address; }
    public BigDecimal getAmount() { return amount; }
    public BigDecimal getBidCost() { return bidCost; }
    public LocalDate getDeliveryDate() { return deliveryDate; }
    public LocalDate getEndDate() { return endDate; }
    public String getStatus() { return status; }
    public int getProgress() { return progress; }
    public String getManagerId() { return managerId; }
    public BigDecimal getCostsManual() { return costsManual; }
    public BigDecimal getInvoicedManual() { return invoicedManual; }
    public BigDecimal getCollectedManual() { return collectedManual; }
    public Map<String, Object> getThresholds() { return thresholds; }
    public Map<String, Object> getAppointments() { return appointments; }
    public List<Map<String, Object>> getContacts() { return contacts; }
    public long getVersion() { return version; }
    public Instant getUpdatedAt() { return updatedAt; }
}
