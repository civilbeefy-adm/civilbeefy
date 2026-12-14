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

/** Ore di un mezzo in un giorno (voce 1.16c). Il costo non c'è: lo calcola la Contabilità. */
public record OraMacchinaDto(UUID id, UUID equipmentId, UUID siteId, LocalDate workDate, BigDecimal hours,
                             String source, String notes, String updatedBy, long version) {

    public record Input(
            @NotNull UUID equipmentId,
            @NotNull UUID siteId,
            @NotNull LocalDate workDate,
            @NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("24") @Digits(integer = 2, fraction = 2)
            BigDecimal hours,
            @Pattern(regexp = "report|register") String source,
            @Size(max = 500) String notes) {
    }

    static OraMacchinaDto from(OraMacchina o) {
        return new OraMacchinaDto(o.getId(), o.getEquipmentId(), o.getSiteId(), o.getWorkDate(), o.getHours(),
                o.getSource(), o.getNotes(), o.getUpdatedBy(), o.getVersion());
    }
}
