package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Movimento del registro gasolio: carico, rifornimento di un mezzo o travaso ({@code targetTankId} è la cisterna di
 * arrivo, solo per i travasi). {@code supplier} e {@code unitPrice} arrivano solo a chi vede i costi delle
 * attrezzature o ha il permesso dei prezzi; agli altri sono {@code null}.
 */
public record MovimentoGasolioDto(UUID id, UUID tankId, UUID siteId, String kind, LocalDate movementDate,
                                  BigDecimal liters, UUID targetTankId, UUID equipmentId, BigDecimal hourMeter, String supplier,
                                  BigDecimal unitPrice, String notes, String updatedBy, long version) {

    public record Input(
            @NotNull UUID tankId,
            @NotNull @Pattern(regexp = "load|refuel|transfer") String kind,
            @NotNull LocalDate movementDate,
            @NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("9999999") @Digits(integer = 7, fraction = 1)
            BigDecimal liters,
            UUID targetTankId,
            UUID equipmentId,
            @DecimalMin("0") @Digits(integer = 8, fraction = 1) BigDecimal hourMeter,
            @Size(max = 200) String supplier,
            @DecimalMin("0") @Digits(integer = 4, fraction = 4) BigDecimal unitPrice,
            @Size(max = 500) String notes) {
    }

    static MovimentoGasolioDto from(MovimentoGasolio m, boolean costi) {
        return new MovimentoGasolioDto(m.getId(), m.getTankId(), m.getSiteId(), m.getKind(), m.getMovementDate(),
                m.getLiters(), m.getTargetTankId(), m.getEquipmentId(), m.getHourMeter(), costi ? m.getSupplier() : null,
                costi ? m.getUnitPrice() : null, m.getNotes(), m.getUpdatedBy(), m.getVersion());
    }
}
