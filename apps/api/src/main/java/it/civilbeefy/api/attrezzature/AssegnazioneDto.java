package it.civilbeefy.api.attrezzature;

import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** Quantità di un'attrezzatura di proprietà su un cantiere (voce 1.16a). */
public record AssegnazioneDto(UUID id, UUID equipmentId, UUID siteId, int quantity, long version) {

    /** {@code quantity = 0} rilascia tutto dal cantiere. */
    public record Input(@NotNull UUID equipmentId, @NotNull UUID siteId, @Min(0) @Max(1_000_000) int quantity) {
    }

    static AssegnazioneDto from(Assegnazione a) {
        return new AssegnazioneDto(a.getId(), a.getEquipmentId(), a.getSiteId(), a.isDeleted() ? 0 : a.getQuantity(),
                a.getVersion());
    }
}
