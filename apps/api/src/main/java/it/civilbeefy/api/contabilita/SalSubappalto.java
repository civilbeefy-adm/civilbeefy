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
 * SAL di un subappaltatore (voce 1.17b). Con {@code status = confirmed} è sotto lucchetto: entra nei costi industriali
 * e non si modifica né si cancella finché chi ha {@code accounting:approve} non lo sblocca. Ripartizione WBS e voci di
 * fornitura e posa stanno in tabelle figlie, riscritte dal servizio con il SAL.
 */
@Entity
@Table(name = "subcontract_sals")
public class SalSubappalto {

    static final String BOZZA = "draft";
    static final String CONFERMATO = "confirmed";

    /** Voce del registro: chi ha fatto cosa e quando (creato, confermato, sbloccato, pagato, pagamento annullato). */
    public record Evento(String action, String by, String byName, String at) {
    }

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "company_name", nullable = false)
    private String companyName;

    @Column(nullable = false)
    private int number;

    @Column(name = "sal_date", nullable = false)
    private LocalDate salDate;

    @Column(name = "progressive_amount")
    private BigDecimal progressiveAmount;

    @Column(nullable = false)
    private BigDecimal amount;

    @Column(nullable = false)
    private BigDecimal retention = BigDecimal.ZERO;

    private String description;

    @Column(name = "supply_and_install", nullable = false)
    private boolean supplyAndInstall;

    @Column(nullable = false)
    private String status = BOZZA;

    @Column(name = "confirmed_by")
    private String confirmedBy;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Column(name = "paid_on")
    private LocalDate paidOn;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Evento> log = new ArrayList<>();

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

    protected SalSubappalto() {
    }

    SalSubappalto(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Scrive i dati del SAL (non lo stato né il pagamento, che hanno le loro regole nel servizio). */
    void aggiorna(SalSubappaltoDto.Input d, String utente, Instant at) {
        this.siteId = d.siteId();
        this.companyName = d.companyName().strip();
        this.number = d.number();
        this.salDate = d.salDate();
        this.progressiveAmount = d.progressiveAmount();
        this.amount = d.amount();
        this.retention = d.retention() == null ? BigDecimal.ZERO : d.retention();
        this.description = d.description() == null || d.description().isBlank() ? null : d.description().strip();
        this.supplyAndInstall = d.supplyAndInstall();
        this.deletedAt = null;
        segna(utente, at);
    }

    void conferma(String utente, String nome, Instant at) {
        this.status = CONFERMATO;
        this.confirmedBy = utente;
        this.confirmedAt = at;
        registra("confirmed", utente, nome, at);
    }

    void sblocca(String utente, String nome, Instant at) {
        this.status = BOZZA;
        this.confirmedBy = null;
        this.confirmedAt = null;
        this.paidOn = null;
        registra("unlocked", utente, nome, at);
    }

    void pagato(LocalDate il, String utente, String nome, Instant at) {
        this.paidOn = il;
        registra(il == null ? "payment_cancelled" : "paid", utente, nome, at);
    }

    void registra(String azione, String utente, String nome, Instant at) {
        List<Evento> nuovo = new ArrayList<>(log == null ? List.of() : log);
        nuovo.add(new Evento(azione, utente, nome, at.toString()));
        this.log = nuovo;
        segna(utente, at);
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

    boolean isDeleted() {
        return deletedAt != null;
    }

    boolean isConfirmed() {
        return CONFERMATO.equals(status);
    }

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public String getCompanyName() { return companyName; }
    public int getNumber() { return number; }
    public LocalDate getSalDate() { return salDate; }
    public BigDecimal getProgressiveAmount() { return progressiveAmount; }
    public BigDecimal getAmount() { return amount; }
    public BigDecimal getRetention() { return retention; }
    public String getDescription() { return description; }
    public boolean isSupplyAndInstall() { return supplyAndInstall; }
    public String getStatus() { return status; }
    public String getConfirmedBy() { return confirmedBy; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public LocalDate getPaidOn() { return paidOn; }
    public List<Evento> getLog() { return log == null ? List.of() : log; }
    public long getVersion() { return version; }
}
