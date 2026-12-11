package it.civilbeefy.api.rapportini;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Racconto del rapportino come lo vede il client (voce 1.13b). */
public record RaccontoDto(UUID id, UUID reportId, UUID siteId, LocalDate reportDate, boolean hasAudio,
                          Integer durationSeconds, String text, String status, String error, Proposta proposal,
                          String createdBy, String createdByName, Instant createdAt, long version) {

    /**
     * Corpo di {@code PUT /api/daily-report-dictations/{id}}. Porta cantiere, giorno e id del rapportino, così un
     * racconto registrato offline crea anche il rapportino se non c'è. {@code status = sorted}: proposta aggiunta.
     */
    public record Input(
            @NotNull UUID reportId,
            @NotNull UUID siteId,
            @NotNull LocalDate reportDate,
            boolean hasAudio,
            @Min(0) @Max(3600) Integer durationSeconds,
            @Size(max = 20000) String text,
            @Pattern(regexp = "ready|sorted") String status) {
    }

    /** Corpo di {@code POST …/{id}/sort}: il testo da smistare, se il capocantiere l'ha corretto. */
    public record Smista(@Size(max = 20000) String text) {
    }

    /** Proposta dell'IA: un testo per ogni gruppo presente, le note del giorno e ciò che non sa dove mettere. */
    public record Proposta(List<Parte> groups, String notes, String unassigned) {

        public Proposta {
            groups = groups == null ? List.of() : List.copyOf(groups);
        }
    }

    /** Il testo proposto per un gruppo del rapportino; {@code uncertain} se l'IA non è sicura. */
    public record Parte(String kind, String key, String label, String text, boolean uncertain) {
    }

    static RaccontoDto from(Racconto r) {
        return new RaccontoDto(r.getId(), r.getReportId(), r.getSiteId(), r.getReportDate(), r.isHasAudio(),
                r.getDurationSeconds(), r.getText(), r.getStatus(), r.getError(), r.getProposal(), r.getCreatedBy(),
                r.getCreatedByName(), r.getCreatedAt(), r.getVersion());
    }
}
