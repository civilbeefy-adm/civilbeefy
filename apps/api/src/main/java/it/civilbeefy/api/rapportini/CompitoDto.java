package it.civilbeefy.api.rapportini;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Compito della lista da fare come lo vede il client (voce 1.13c), con i nomi di destinatari e attrezzature già
 * risolti (l'operaio non ha i permessi per leggere l'elenco del personale o il parco).
 */
public record CompitoDto(UUID id, UUID siteId, String title, String details, LocalDate dueDate, BigDecimal latitude,
                         BigDecimal longitude, List<UUID> assigneeWorkers, List<UUID> assigneeTeams,
                         List<Destinatario> assignees, List<UUID> equipmentIds, List<Mezzo> equipment, String stage,
                         String status, String doneBy, Instant doneAt, UUID forwardedFrom, int forwards,
                         String createdBy, String createdByName, Instant createdAt, List<Esito> outcomes,
                         long version) {

    /**
     * Corpo di {@code PUT /api/todo-tasks/{id}}. {@code stage = to_site_manager}: il Manager lo manda al capocantiere;
     * {@code forwardedFrom}: il compito del Manager che il capocantiere gira alle squadre.
     */
    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 200) String title,
            @Size(max = 4000) String details,
            @NotNull LocalDate dueDate,
            @DecimalMin("-90") @DecimalMax("90") BigDecimal latitude,
            @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
            @NotNull @Size(max = 100) List<@NotNull UUID> assigneeWorkers,
            @NotNull @Size(max = 50) List<@NotNull UUID> assigneeTeams,
            @NotNull @Size(max = 50) List<@NotNull UUID> equipmentIds,
            @Pattern(regexp = "to_site_manager|assigned") String stage,
            @Pattern(regexp = "open|done") String status,
            UUID forwardedFrom) {
    }

    /** Corpo di {@code PUT /api/todo-task-outcomes/{id}}: l'esito di chi lavora. */
    public record EsitoInput(@NotNull UUID taskId, @NotNull Boolean done, @Size(max = 2000) String note) {
    }

    /** Destinatario: {@code worker} una persona, {@code team} una squadra (id del caposquadra). */
    public record Destinatario(String kind, UUID id, String label) {
    }

    public record Mezzo(UUID id, String name) {
    }

    public record Esito(UUID id, UUID taskId, UUID workerId, String workerName, boolean done, String note,
                        Instant updatedAt, long version) {
    }

    /** Un compito in «Le mie ore»: {@code canReport} se chi legge può mandarne l'esito. */
    public record Mio(CompitoDto task, boolean canReport) {
    }

    /** Risposta di {@code GET /api/todo-tasks/mine}: la persona collegata all'utente (null se non c'è) e i compiti. */
    public record Miei(UUID workerId, List<Mio> tasks) {
    }
}
