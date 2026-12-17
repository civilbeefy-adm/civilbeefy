package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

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
 * Attrezzatura come la vede il client (voce 1.16a). I costi ({@code hourlyCost}, {@code rentalRate},
 * {@code purchasePrice}, {@code salePrice}) sono null per chi non li vede ({@code costsVisible = false}).
 * {@code assignments} sono i cantieri su cui è caricata (solo per quelle di proprietà).
 */
public record AttrezzaturaDto(UUID id, String name, String category, String origin, boolean detailed, String serial,
                              String brandModel, int quantity, BigDecimal hourlyCost, String condition,
                              LocalDate inspectionDue, LocalDate insuranceDue, LocalDate maintenanceDue, UUID siteId,
                              String supplier, LocalDate rentalFrom, LocalDate rentalTo, BigDecimal rentalRate,
                              String rentalRateUnit, LocalDate returnedOn, LocalDate purchaseDate,
                              BigDecimal purchasePrice, LocalDate soldOn, BigDecimal salePrice, String saleNote,
                              String notes, List<AssegnazioneDto> assignments, boolean costsVisible, long version) {

    public record Input(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 100) String category,
            @NotNull @Pattern(regexp = "owned|rented|purchased") String origin,
            boolean detailed,
            @Size(max = 100) String serial,
            @Size(max = 200) String brandModel,
            @Min(1) @Max(1_000_000) int quantity,
            @DecimalMin("0") @DecimalMax("99999.99") BigDecimal hourlyCost,
            @Pattern(regexp = "ok|fault|maintenance") String condition,
            LocalDate inspectionDue,
            LocalDate insuranceDue,
            LocalDate maintenanceDue,
            UUID siteId,
            @Size(max = 200) String supplier,
            LocalDate rentalFrom,
            LocalDate rentalTo,
            @DecimalMin("0") @DecimalMax("999999999.99") BigDecimal rentalRate,
            @Pattern(regexp = "day|week|month") String rentalRateUnit,
            LocalDate returnedOn,
            LocalDate purchaseDate,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal purchasePrice,
            LocalDate soldOn,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal salePrice,
            @Size(max = 1000) String saleNote,
            @Size(max = 2000) String notes) {

        /** Noleggi e acquisti sono sempre di un cantiere; il parco di proprietà si carica sui cantieri a parte. */
        @AssertTrue(message = "Indica il cantiere del noleggio o dell'acquisto")
        public boolean isCantiereIndicato() {
            return "owned".equals(origin) || siteId != null;
        }

        @AssertTrue(message = "La fine del noleggio non può essere prima dell'inizio")
        public boolean isNoleggioCoerente() {
            return rentalFrom == null || rentalTo == null || !rentalTo.isBefore(rentalFrom);
        }
    }

    static AttrezzaturaDto from(Attrezzatura a, List<AssegnazioneDto> assegnazioni, boolean costi) {
        return new AttrezzaturaDto(a.getId(), a.getName(), a.getCategory(), a.getOrigin(), a.isDetailed(),
                a.getSerial(), a.getBrandModel(), a.getQuantity(), costi ? a.getHourlyCost() : null,
                a.getCondition(), a.getInspectionDue(), a.getInsuranceDue(), a.getMaintenanceDue(), a.getSiteId(),
                a.getSupplier(), a.getRentalFrom(), a.getRentalTo(), costi ? a.getRentalRate() : null,
                costi ? a.getRentalRateUnit() : null, a.getReturnedOn(), a.getPurchaseDate(),
                costi ? a.getPurchasePrice() : null, a.getSoldOn(), costi ? a.getSalePrice() : null,
                a.getSaleNote(), a.getNotes(), assegnazioni, costi, a.getVersion());
    }
}
