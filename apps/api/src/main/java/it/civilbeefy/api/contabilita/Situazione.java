package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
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

/**
 * Situazione del cantiere «a tutto il…» (voce 1.17d). Con {@code status = confirmed} è sotto lucchetto: i numeri
 * automatici sono fotografati in {@code snapshot} (JSON di {@link FigureSituazioneDto}) e niente cambia finché chi ha
 * {@code accounting:approve} non la sblocca. Le righe scritte a mano stanno in {@code site_statement_rows}.
 */
@Entity
@Table(name = "site_statements")
public class Situazione {

    static final String BOZZA = "draft";
    static final String CONFERMATA = "confirmed";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "site_id", nullable = false)
    private UUID siteId;

    @Column(name = "as_of", nullable = false)
    private LocalDate asOf;

    @Column(name = "company_share_pct", nullable = false)
    private BigDecimal companySharePct = BigDecimal.valueOf(100);

    @Column(nullable = false)
    private BigDecimal variations = BigDecimal.ZERO;

    @Column(nullable = false)
    private BigDecimal advance = BigDecimal.ZERO;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "overhead_periods", nullable = false, columnDefinition = "jsonb")
    private List<SituazioneDto.PeriodoSg> overheadPeriods = new ArrayList<>();

    @Column(name = "bid_profit")
    private BigDecimal bidProfit;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "item_ids", nullable = false, columnDefinition = "jsonb")
    private Map<String, UUID> itemIds = new LinkedHashMap<>();

    @Column(nullable = false)
    private String status = BOZZA;

    @Column(name = "confirmed_by")
    private String confirmedBy;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    /** JSON di {@link FigureSituazioneDto}, scritto dal servizio con il mapper dell'applicazione. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private String snapshot;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<SalSubappalto.Evento> log = new ArrayList<>();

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

    protected Situazione() {
    }

    Situazione(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    /** Scrive i dati (non lo stato, che ha le sue regole nel servizio). */
    void aggiorna(SituazioneDto.Input d, String utente, Instant at) {
        this.siteId = d.siteId();
        this.asOf = d.asOf();
        this.companySharePct = d.companySharePct();
        this.variations = d.variations();
        this.advance = d.advance();
        this.overheadPeriods = new ArrayList<>(d.overheadPeriods());
        this.bidProfit = d.bidProfit();
        this.itemIds = new LinkedHashMap<>(d.itemIds());
        this.deletedAt = null;
        segna(utente, at);
    }

    void conferma(String fotografia, String utente, String nome, Instant at) {
        this.status = CONFERMATA;
        this.snapshot = fotografia;
        this.confirmedBy = utente;
        this.confirmedAt = at;
        registra("confirmed", utente, nome, at);
    }

    void sblocca(String utente, String nome, Instant at) {
        this.status = BOZZA;
        this.snapshot = null;
        this.confirmedBy = null;
        this.confirmedAt = null;
        registra("unlocked", utente, nome, at);
    }

    void registra(String azione, String utente, String nome, Instant at) {
        List<SalSubappalto.Evento> nuovo = new ArrayList<>(log == null ? List.of() : log);
        nuovo.add(new SalSubappalto.Evento(azione, utente, nome, at.toString()));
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
        return CONFERMATA.equals(status);
    }

    public UUID getId() { return id; }
    public UUID getSiteId() { return siteId; }
    public LocalDate getAsOf() { return asOf; }
    public BigDecimal getCompanySharePct() { return companySharePct; }
    public BigDecimal getVariations() { return variations; }
    public BigDecimal getAdvance() { return advance; }
    public List<SituazioneDto.PeriodoSg> getOverheadPeriods() {
        return overheadPeriods == null ? List.of() : overheadPeriods;
    }
    public BigDecimal getBidProfit() { return bidProfit; }
    public Map<String, UUID> getItemIds() { return itemIds == null ? Map.of() : itemIds; }
    public String getStatus() { return status; }
    public String getConfirmedBy() { return confirmedBy; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public String getSnapshot() { return snapshot; }
    public List<SalSubappalto.Evento> getLog() { return log == null ? List.of() : log; }
    public long getVersion() { return version; }
}
