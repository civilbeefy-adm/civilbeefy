package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Segnalazione come la vede il client (voce 1.16b). {@code cost} è null per chi non vede i costi. */
public record SegnalazioneDto(UUID id, UUID equipmentId, UUID siteId, String kind, String description,
                              String status, String reportedBy, String reportedByName, String takenBy,
                              Instant takenAt, String closedBy, Instant closedAt, String outcome, BigDecimal cost,
                              String conditionAfter, Instant createdAt, long version) {

    public record Input(
            @NotNull UUID equipmentId,
            UUID siteId,
            @NotNull @Pattern(regexp = "fault|maintenance|request") String kind,
            @NotBlank @Size(max = 2000) String description,
            @Pattern(regexp = "open|taken|closed") String status,
            @Size(max = 2000) String outcome,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal cost,
            @Pattern(regexp = "ok|fault|maintenance") String conditionAfter) {
    }

    static SegnalazioneDto from(Segnalazione s, boolean costi) {
        return new SegnalazioneDto(s.getId(), s.getEquipmentId(), s.getSiteId(), s.getKind(), s.getDescription(),
                s.getStatus(), s.getReportedBy(), s.getReportedByName(), s.getTakenBy(), s.getTakenAt(),
                s.getClosedBy(), s.getClosedAt(), s.getOutcome(), costi ? s.getCost() : null, s.getConditionAfter(),
                s.getCreatedAt(), s.getVersion());
    }
}
