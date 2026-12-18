package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Fattura di manutenzione come la vede chi ha la voce «Fatture manutenzioni» (voce 1.16e). */
public record FatturaManutenzioneDto(UUID id, String supplierName, String invoiceNumber, LocalDate invoiceDate,
                                     List<Riga> lines, BigDecimal total, String notes, Instant createdAt,
                                     long version) {

    static final String TIPI = "ordinary|repair|inspection|tyres|other";

    /**
     * Una riga per mezzo (decisione 9): tipo di intervento ({@code ordinary} tagliando, {@code repair} riparazione,
     * {@code inspection} revisione o verifica, {@code tyres} pneumatici o cingoli, {@code other}), cosa è stato fatto,
     * imponibile; {@code reportId} chiude la segnalazione aperta del mezzo (decisione 12); {@code nextMaintenanceDue}
     * aggiorna la «prossima manutenzione» del mezzo.
     */
    public record Riga(
            @NotNull UUID id,
            @NotNull UUID equipmentId,
            @NotNull @Pattern(regexp = TIPI) String kind,
            @NotBlank @Size(max = 1000) String description,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal taxableAmount,
            UUID reportId,
            LocalDate nextMaintenanceDue) {
    }

    public record Input(
            @NotBlank @Size(max = 200) String supplierName,
            @Size(max = 60) String invoiceNumber,
            @NotNull LocalDate invoiceDate,
            @NotEmpty @Size(max = 50) List<@Valid @NotNull Riga> lines,
            @Size(max = 2000) String notes) {
    }

    /**
     * Riga «Manutenzioni» della scheda di un mezzo (decisione 10): chi non ha la voce «Fatture manutenzioni» la vede
     * senza importo ({@code taxableAmount} null).
     */
    public record VoceMezzo(UUID invoiceId, LocalDate invoiceDate, String supplierName, String invoiceNumber,
                            String kind, String description, BigDecimal taxableAmount) {
    }

    /** Segnalazione aperta di un mezzo, da collegare a una riga (decisione 12): solo i dati per sceglierla. */
    public record SegnalazioneAperta(UUID id, UUID equipmentId, String kind, String description, Instant createdAt) {
    }

    static FatturaManutenzioneDto from(FatturaManutenzione f) {
        BigDecimal totale = f.getLines().stream().map(Riga::taxableAmount).filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return new FatturaManutenzioneDto(f.getId(), f.getSupplierName(), f.getInvoiceNumber(), f.getInvoiceDate(),
                f.getLines(), totale, f.getNotes(), f.getCreatedAt(), f.getVersion());
    }
}
