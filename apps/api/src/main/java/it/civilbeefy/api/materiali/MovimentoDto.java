package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Materiale usato in un cantiere (scarico, voce 1.14c) come lo vede il client. */
public record MovimentoDto(UUID id, UUID siteId, UUID materialId, BigDecimal quantity, UUID wbsTaskId,
                           LocalDate movementDate, String note, String createdBy, long version) {

    /** Corpo di {@code PUT /api/material-movements/{id}}. */
    public record Input(
            @NotNull UUID siteId,
            @NotNull UUID materialId,
            @NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("99999999999") BigDecimal quantity,
            UUID wbsTaskId,
            @NotNull LocalDate movementDate,
            @Size(max = 1000) String note) {
    }

    static MovimentoDto from(Movimento m) {
        return new MovimentoDto(m.getId(), m.getSiteId(), m.getMaterialId(), m.getQuantity(), m.getWbsTaskId(),
                m.getMovementDate(), m.getNote(), m.getCreatedBy(), m.getVersion());
    }
}
