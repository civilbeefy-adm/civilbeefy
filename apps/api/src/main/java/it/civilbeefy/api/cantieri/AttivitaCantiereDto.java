package it.civilbeefy.api.cantieri;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Attività del Gantt come la vede il client. */
public record AttivitaCantiereDto(UUID id, UUID siteId, String name, LocalDate startDate, LocalDate endDate,
                                  int progress, List<UUID> dependsOn, String notes, long version) {

    /** Corpo del {@code PUT}: l'id è nell'URL; il cantiere non si cambia dopo la creazione. */
    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 200) String name,
            @NotNull LocalDate startDate,
            @NotNull LocalDate endDate,
            @Min(0) @Max(100) int progress,
            @Size(max = 50) List<@NotNull UUID> dependsOn,
            @Size(max = 2000) String notes) {

        @AssertTrue(message = "La fine non può precedere l'inizio")
        public boolean isPeriodoValido() {
            return startDate == null || endDate == null || !endDate.isBefore(startDate);
        }
    }

    static AttivitaCantiereDto from(AttivitaCantiere a) {
        return new AttivitaCantiereDto(a.getId(), a.getSiteId(), a.getName(), a.getStartDate(), a.getEndDate(),
                a.getProgress(), a.getDependsOn(), a.getNotes(), a.getVersion());
    }
}
