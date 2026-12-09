package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Ore del giorno come le vede il client (voci 1.12b-c). Nessun costo orario: quello resta nell'elenco personale. */
public record OraLavoroDto(UUID id, UUID workerId, UUID siteId, LocalDate workDate, BigDecimal workerHours,
                           String workerActivity, Instant workerSentAt, BigDecimal managerHours,
                           String managerActivity, BigDecimal cigHours, String confirmedBy, Instant confirmedAt,
                           String enteredBy, BigDecimal effectiveHours, boolean differs, long version) {

    /**
     * Corpo di {@code PUT /api/work-hours/{id}}. {@code role} dice chi scrive: {@code worker} (l'operaio, o il
     * caposquadra per lui) scrive solo i campi {@code worker*}; {@code manager} (il capocantiere) solo
     * {@code manager*}, {@code cigHours} e {@code confirmed}. Gli altri campi vengono ignorati.
     */
    public record Input(
            @NotNull @Pattern(regexp = "worker|manager") String role,
            @NotNull UUID workerId,
            @NotNull UUID siteId,
            @NotNull LocalDate workDate,
            @DecimalMin("0") @DecimalMax("24") BigDecimal workerHours,
            @Size(max = 2000) String workerActivity,
            boolean send,
            @DecimalMin("0") @DecimalMax("24") BigDecimal managerHours,
            @Size(max = 2000) String managerActivity,
            @DecimalMin("0") @DecimalMax("24") BigDecimal cigHours,
            boolean confirmed) {
    }

    /** Persona come la vedono le pagine delle ore: senza costo, telefono né utente collegato. */
    public record PersonaOre(UUID id, String kind, String firstName, String lastName, String qualification,
                             String companyName, boolean active, UUID siteId, boolean teamLeader,
                             UUID teamLeaderId) {

        static PersonaOre from(Persona p) {
            return new PersonaOre(p.getId(), p.getKind(), p.getFirstName(), p.getLastName(), p.getQualification(),
                    p.getCompanyName(), p.isActive(), p.getSiteId(), p.isTeamLeader(), p.getTeamLeaderId());
        }
    }

    public record CantiereOre(UUID id, String code, String name) {
    }

    /**
     * Risposta delle letture: le persone che interessano la pagina (per «Le mie ore» solo la propria, {@code me}),
     * le righe del periodo e i cantieri citati.
     */
    public record Vista(PersonaOre me, List<PersonaOre> people, List<OraLavoroDto> rows, List<CantiereOre> sites) {
    }

    static OraLavoroDto from(OraLavoro o) {
        BigDecimal effettive = o.oreEffettive();
        boolean diverse = o.getManagerHours() != null && o.getWorkerHours() != null
                && o.getManagerHours().compareTo(o.getWorkerHours()) != 0;
        return new OraLavoroDto(o.getId(), o.getWorkerId(), o.getSiteId(), o.getWorkDate(), o.getWorkerHours(),
                o.getWorkerActivity(), o.getWorkerSentAt(), o.getManagerHours(), o.getManagerActivity(),
                o.getCigHours(), o.getConfirmedBy(), o.getConfirmedAt(), o.getEnteredBy(), effettive, diverse,
                o.getVersion());
    }
}
