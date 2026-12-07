package it.civilbeefy.api.cantieri;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Attività del Gantt come la vede il client. */
public record AttivitaCantiereDto(UUID id, UUID siteId, UUID parentId, String name, LocalDate startDate,
                                  LocalDate endDate, int progress, boolean milestone, int sortOrder, String color,
                                  String assignee,
                                  List<Collegamento> links, String notes, long version) {

    /** Corpo del {@code PUT}: l'id è nell'URL; il cantiere non si cambia dopo la creazione. */
    public record Input(
            @NotNull UUID siteId,
            UUID parentId,
            @NotBlank @Size(max = 200) String name,
            @NotNull LocalDate startDate,
            @NotNull LocalDate endDate,
            @Min(0) @Max(100) int progress,
            boolean milestone,
            @Min(0) @Max(1_000_000) int sortOrder,
            @Pattern(regexp = "primary|secondary|tertiary|error") String color,
            @Size(max = 100) String assignee,
            @Size(max = 50) List<@NotNull @Valid Collegamento> links,
            @Size(max = 2000) String notes) {

        @AssertTrue(message = "La fine non può precedere l'inizio")
        public boolean isPeriodoValido() {
            return startDate == null || endDate == null || !endDate.isBefore(startDate);
        }

        @AssertTrue(message = "Una milestone è un solo giorno")
        public boolean isMilestoneValida() {
            return !milestone || startDate == null || endDate == null || startDate.equals(endDate);
        }
    }

    static AttivitaCantiereDto from(AttivitaCantiere a) {
        return new AttivitaCantiereDto(a.getId(), a.getSiteId(), a.getParentId(), a.getName(), a.getStartDate(),
                a.getEndDate(), a.getProgress(), a.isMilestone(), a.getSortOrder(), a.getColor(), a.getAssignee(),
                a.getLinks(), a.getNotes(), a.getVersion());
    }
}
