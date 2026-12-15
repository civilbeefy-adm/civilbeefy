package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Cisterna di gasolio con la giacenza calcolata dal server (carichi meno rifornimenti). */
public record CisternaDto(UUID id, UUID siteId, String name, BigDecimal capacityLiters, BigDecimal stockLiters,
                          String notes, long version) {

    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 120) String name,
            @NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("9999999") @Digits(integer = 7, fraction = 1)
            BigDecimal capacityLiters,
            @Size(max = 500) String notes) {
    }

    static CisternaDto from(Cisterna c, BigDecimal giacenza) {
        return new CisternaDto(c.getId(), c.getSiteId(), c.getName(), c.getCapacityLiters(), giacenza, c.getNotes(),
                c.getVersion());
    }
}
