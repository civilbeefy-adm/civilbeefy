package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Situazione del cantiere come la vede il client (voce 1.17d). {@code snapshot}: i numeri automatici fotografati alla
 * conferma (null in bozza: il client li chiede a {@code GET /api/accounting/statement-figures}).
 */
public record SituazioneDto(UUID id, UUID siteId, LocalDate asOf, BigDecimal companySharePct, BigDecimal variations,
                            BigDecimal advance, List<PeriodoSg> overheadPeriods, BigDecimal bidProfit,
                            Map<String, UUID> itemIds, String status, String confirmedBy, Instant confirmedAt,
                            FigureSituazioneDto snapshot, List<Riga> rows, List<SalSubappalto.Evento> log,
                            long version) {

    /** Voci a cui si appendono allegati per la voce intera (oltre a quelli delle singole righe). */
    static final String VOCI = "a1|a2|a3|a4|a5|p1|p1e1|p1e2|p2|p3|p4|c";

    /**
     * Spese generali per periodo: {@code toYear} è l'ultimo anno del periodo (null per l'ultimo, «e seguenti»). I costi
     * P1 si dividono per anno; righe manuali e rettifiche stanno nell'ultimo periodo.
     */
    public record PeriodoSg(@Size(max = 100) String label, @Min(1990) @Max(2200) Integer toYear,
                            @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal pct) {
    }

    /**
     * Riga scritta a mano. Per le stime ({@code p1e2}, {@code p4}) con giorni e tariffa giornaliera l'importo è
     * N° × n° × giorni × €/giorno, ricalcolato dal server.
     */
    public record Riga(
            @NotNull UUID id,
            @NotNull @Pattern(regexp = "a2|a3|a4|a5|p1e1|p1e2|p2|p3|p4") String section,
            @NotBlank @Size(max = 500) String description,
            @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal amount,
            @Size(max = 200) String supplier,
            @Size(max = 50) String invoiceNumber,
            LocalDate invoiceDate,
            @Size(max = 100) String costType,
            @Size(max = 100) String competence,
            @Pattern(regexp = "estimate|provisional|final") String estimateState,
            @DecimalMin("0") @DecimalMax("99999999999.999") BigDecimal quantityA,
            @DecimalMin("0") @DecimalMax("99999999999.999") BigDecimal quantityB,
            @DecimalMin("0") @DecimalMax("99999999.99") BigDecimal days,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal dailyRate,
            @Size(max = 1000) String note) {

        public Riga {
            if (days != null && dailyRate != null) {
                amount = (quantityA == null ? BigDecimal.ONE : quantityA)
                        .multiply(quantityB == null ? BigDecimal.ONE : quantityB)
                        .multiply(days).multiply(dailyRate).setScale(2, RoundingMode.HALF_UP);
            }
        }

        @AssertTrue(message = "Ogni riga ha un importo, o giorni e tariffa giornaliera")
        public boolean isImportoPresente() {
            return amount != null;
        }
    }

    public record Input(
            @NotNull UUID siteId,
            @NotNull LocalDate asOf,
            @DecimalMin(value = "0", inclusive = false) @DecimalMax("100") BigDecimal companySharePct,
            @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal variations,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal advance,
            @Size(max = 10) List<@Valid @NotNull PeriodoSg> overheadPeriods,
            @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal bidProfit,
            @Size(max = 12) Map<@Pattern(regexp = VOCI) String, @NotNull UUID> itemIds,
            @NotNull @Pattern(regexp = "draft|confirmed") String status,
            @Size(max = 500) List<@Valid @NotNull Riga> rows) {

        public Input {
            companySharePct = companySharePct == null ? BigDecimal.valueOf(100) : companySharePct;
            variations = variations == null ? BigDecimal.ZERO : variations;
            advance = advance == null ? BigDecimal.ZERO : advance;
            overheadPeriods = overheadPeriods == null ? List.of() : List.copyOf(overheadPeriods);
            itemIds = itemIds == null ? Map.of() : Map.copyOf(itemIds);
            rows = rows == null ? List.of() : List.copyOf(rows);
        }

        /** Gli anni di confine crescono, e solo l'ultimo periodo è aperto («e seguenti»). */
        @AssertTrue(message = "I periodi delle spese generali vanno in ordine e solo l'ultimo resta aperto")
        public boolean isPeriodiCoerenti() {
            Integer prima = null;
            for (int i = 0; i < overheadPeriods.size(); i++) {
                PeriodoSg p = overheadPeriods.get(i);
                boolean ultimo = i == overheadPeriods.size() - 1;
                if (ultimo != (p.toYear() == null) || (prima != null && p.toYear() != null && p.toYear() <= prima)) {
                    return false;
                }
                prima = p.toYear();
            }
            return true;
        }

        /** Anni di confine delle spese generali (tutti tranne l'ultimo periodo). */
        List<Integer> anniDiConfine() {
            return overheadPeriods.stream().map(PeriodoSg::toYear).filter(a -> a != null).toList();
        }
    }
}
