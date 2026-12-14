package it.civilbeefy.api.economia;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

/** Dati delle condizioni economiche scambiati con la console (voce 1.5). Importi netti, in euro. */
public final class EconomiaDtos {

    private EconomiaDtos() {
    }

    /** Campi vuoti: IVA 22, sconto 0, nessun mese gratuito, scadenza il giorno 1. */
    public record CondizioneInput(@NotNull LocalDate validFrom,
                                  @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal salePrice,
                                  @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal unitFee,
                                  @PositiveOrZero @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal vatRate,
                                  @PositiveOrZero @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal discountPercent,
                                  @Min(0) @Max(120) Integer freeMonths, @Min(1) @Max(28) Integer dueDay,
                                  @Size(max = 2000) String notes) {
    }

    public record CondizioneDto(UUID id, LocalDate validFrom, BigDecimal salePrice, BigDecimal unitFee,
                                BigDecimal vatRate, BigDecimal discountPercent, int freeMonths, int dueDay,
                                String notes, Instant createdAt, String createdByName) {
    }

    /** {@code status}: {@code open} o {@code cancelled}. L'importo lordo si calcola da netto e aliquota. */
    public record ScadenzaInput(@NotNull LocalDate periodMonth, @NotNull LocalDate dueOn,
                                @NotNull @Min(0) Integer usersBilled,
                                @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal amountNet,
                                @NotNull @PositiveOrZero @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal vatRate,
                                @Pattern(regexp = "open|cancelled") String status, @Size(max = 2000) String notes) {
    }

    /**
     * {@code state}: gratuita ({@code free}), da incassare ({@code to_collect}), parziale ({@code partial}),
     * incassata ({@code paid}), in ritardo ({@code overdue}) o annullata ({@code cancelled}): calcolato.
     */
    public record ScadenzaDto(UUID id, LocalDate periodMonth, LocalDate dueOn, int usersBilled, BigDecimal amountNet,
                              BigDecimal vatRate, BigDecimal amountGross, BigDecimal received, BigDecimal balance,
                              String state, int daysOverdue, String notes, boolean generated, List<IncassoDto> receipts) {
    }

    public record IncassoInput(@NotNull LocalDate receivedOn,
                               @NotNull @Positive @Digits(integer = 10, fraction = 2) BigDecimal amount,
                               @NotNull @Pattern(regexp = "transfer|card|cash|other") String method,
                               @Size(max = 100) String invoiceRef, @Size(max = 2000) String notes) {
    }

    /** Lo storno annulla per intero un incasso: il motivo è obbligatorio. */
    public record StornoInput(@NotNull LocalDate receivedOn, @NotBlank @Size(max = 2000) String notes) {
    }

    public record IncassoDto(UUID id, LocalDate receivedOn, BigDecimal amount, UUID reversesId, String method,
                             String invoiceRef, String notes, Instant createdAt, String createdByName) {
    }

    /** Soglia di sospensione automatica in giorni di ritardo; vuota = nessuna sospensione automatica. */
    public record StatoFatturazioneInput(@Min(1) @Max(365) Integer autoSuspendDays) {
    }

    public record StatoFatturazioneDto(Integer autoSuspendDays, Instant autoSuspendedAt, Instant reactivatedAt) {
    }

    public record RiepilogoDto(BigDecimal received, BigDecimal toCollect, BigDecimal overdue) {
    }

    /** Scheda economica di un'azienda; {@code usersPurchased} da {@code licenses.max_users}. */
    public record EconomiaAziendaDto(Integer usersPurchased, CondizioneDto current, List<CondizioneDto> pricing,
                                     List<ScadenzaDto> dues, RiepilogoDto summary, StatoFatturazioneDto billing) {
    }

    /**
     * Scadenza nell'elenco di tutte le aziende (pagina Pagamenti). {@code tenantStatus} è vuoto per un'azienda
     * eliminata, di cui resta solo il nome; {@code due} non porta gli incassi.
     */
    public record RigaScadenzaDto(UUID tenantId, String tenantName, String tenantStatus, ScadenzaDto due) {
    }

    /** Riga del riepilogo per dashboard: un'azienda in un mese. Il nome resta anche dopo l'eliminazione. */
    public record RigaRiepilogoDto(UUID tenantId, String tenantName, BigDecimal expectedNet, BigDecimal expectedGross,
                                   BigDecimal collected, int overdueCount, BigDecimal overdueGross) {
        public RigaRiepilogoDto conNome(String name) {
            return new RigaRiepilogoDto(tenantId, name, expectedNet, expectedGross, collected, overdueCount, overdueGross);
        }
    }

    public record MeseRiepilogoDto(String month, List<RigaRiepilogoDto> tenants) {
    }

    /** {@code collected} è lordo e per mese di incasso; il resto per mese di competenza. */
    public record RiepilogoPiattaformaDto(String from, String to, int activeClients, List<MeseRiepilogoDto> months) {
    }
}
