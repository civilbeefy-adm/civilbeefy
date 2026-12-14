package it.civilbeefy.api.maestranze;

import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Squadra come la vede il client (voce 1.12m). */
public record SquadraDto(UUID id, UUID siteId, String name, UUID leaderId, boolean active, String notes,
                         long version) {

    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 100) String name,
            /** Facoltativo: la squadra nasce senza caposquadra e lo si imposta dopo (voce 1.12p, ADR 0063). */
            UUID leaderId,
            boolean active,
            @Size(max = 2000) String notes) {
    }

    static SquadraDto from(Squadra s) {
        return new SquadraDto(s.getId(), s.getSiteId(), s.getName(), s.getLeaderId(), s.isActive(), s.getNotes(),
                s.getVersion());
    }
}
