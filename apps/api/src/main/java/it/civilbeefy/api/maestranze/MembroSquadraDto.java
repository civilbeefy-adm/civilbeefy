package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/** Appartenenza di una persona a una squadra, come la vede il client (voce 1.12m). */
public record MembroSquadraDto(UUID id, UUID squadId, UUID workerId, LocalDate validFrom, LocalDate validUntil,
                               String role, long version) {

    public record Input(
            @NotNull UUID squadId,
            @NotNull UUID workerId,
            @NotNull LocalDate validFrom,
            LocalDate validUntil,
            @NotNull @Pattern(regexp = "leader|worker") String role) {

        @AssertTrue(message = "La data di fine non precede l'inizio")
        public boolean isDateCoerenti() {
            return validFrom == null || validUntil == null || !validUntil.isBefore(validFrom);
        }
    }

    static MembroSquadraDto from(MembroSquadra m) {
        return new MembroSquadraDto(m.getId(), m.getSquadId(), m.getWorkerId(), m.getValidFrom(), m.getValidUntil(),
                m.getRole(), m.getVersion());
    }
}
