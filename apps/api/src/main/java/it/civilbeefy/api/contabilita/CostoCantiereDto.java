package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Costo scritto a mano (voce 1.17a). L'importo può essere negativo: una rettifica o uno storno. */
public record CostoCantiereDto(UUID id, UUID siteId, String category, String description, BigDecimal amount,
                               LocalDate costDate, UUID wbsTaskId, long version) {

    public record Input(
            @NotNull UUID siteId,
            @NotNull @Pattern(regexp = "labour|subcontract|materials|equipment|other") String category,
            @NotBlank @Size(max = 500) String description,
            @NotNull @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal amount,
            @NotNull LocalDate costDate,
            UUID wbsTaskId) {
    }

    static CostoCantiereDto from(CostoCantiere c) {
        return new CostoCantiereDto(c.getId(), c.getSiteId(), c.getCategory(), c.getDescription(), c.getAmount(),
                c.getCostDate(), c.getWbsTaskId(), c.getVersion());
    }
}
