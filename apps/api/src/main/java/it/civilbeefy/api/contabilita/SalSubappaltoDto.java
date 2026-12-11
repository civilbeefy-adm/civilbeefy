package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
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
 * SAL di un subappaltatore come lo vede il client (voce 1.17b). {@code dueDate} (scadenza del pagamento) è la data del
 * SAL più i giorni di pagamento del cantiere, null se il cantiere non li ha.
 */
public record SalSubappaltoDto(UUID id, UUID siteId, String companyName, int number, LocalDate salDate,
                               BigDecimal progressiveAmount, BigDecimal amount, BigDecimal retention,
                               String description, boolean supplyAndInstall, String status, String confirmedBy,
                               Instant confirmedAt, LocalDate paidOn, LocalDate dueDate, List<Ripartizione> splits,
                               List<VoceFornitura> deliveryNotes, List<SalSubappalto.Evento> log, long version) {

    /** Quota dell'importo su un'attività della WBS. */
    public record Ripartizione(@NotNull UUID wbsTaskId,
                               @NotNull @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99")
                               BigDecimal amount) {
    }

    /**
     * Riga di fornitura e posa: un DDT compreso nel SAL ({@code deliveryNoteId}, che non conta più nei materiali)
     * oppure una voce di posa con descrizione e importo.
     */
    public record VoceFornitura(UUID deliveryNoteId, @Size(max = 500) String description,
                                @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal amount) {

        @AssertTrue(message = "Ogni voce di posa ha descrizione e importo")
        public boolean isCompleta() {
            return deliveryNoteId != null || (description != null && !description.isBlank() && amount != null);
        }
    }

    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 200) String companyName,
            @Min(1) @Max(100_000) int number,
            @NotNull LocalDate salDate,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal progressiveAmount,
            @NotNull @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal amount,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal retention,
            @Size(max = 2000) String description,
            boolean supplyAndInstall,
            @NotNull @Pattern(regexp = "draft|confirmed") String status,
            LocalDate paidOn,
            @Size(max = 200) List<@Valid Ripartizione> splits,
            @Size(max = 500) List<@Valid VoceFornitura> deliveryNotes) {

        public Input {
            splits = splits == null ? List.of() : List.copyOf(splits);
            deliveryNotes = deliveryNotes == null || !supplyAndInstall ? List.of() : List.copyOf(deliveryNotes);
        }

        @AssertTrue(message = "Si segna pagato solo un SAL confermato")
        public boolean isPagamentoCoerente() {
            return paidOn == null || "confirmed".equals(status);
        }
    }
}
