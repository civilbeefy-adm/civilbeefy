package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Ore del giorno come le vede il client (voci 1.12b-c, 1.12e). Nessun costo orario: quello resta nell'elenco
 * personale. Cassa integrazione: {@code workerCig*} è la proposta dell'operaio, {@code cigHours}/{@code cigReason}
 * la scelta del capocantiere (vuota = vale la proposta), {@code effectiveCig*} quella che conta e
 * {@code cigDiffers} se le due sono diverse (in giallo).
 */
public record OraLavoroDto(UUID id, UUID workerId, UUID siteId, LocalDate workDate, BigDecimal workerHours,
                           String workerActivity, BigDecimal workerCigHours, String workerCigReason,
                           String workerWeather, Instant workerSentAt, BigDecimal managerHours, String managerActivity,
                           BigDecimal cigHours, String cigReason, String absenceReason, String confirmedBy, Instant confirmedAt,
                           String enteredBy, BigDecimal effectiveHours, boolean differs,
                           BigDecimal effectiveCigHours, String effectiveCigReason, boolean cigDiffers,
                           long version) {

    /** Motivi della cassa integrazione: pioggia, neve o gelo, vento forte, caldo eccessivo, altro. */
    static final String MOTIVI_CIG = "rain|snow_frost|wind|heat|other";

    /** Motivi dell'assenza (voce 4.5b): ferie, malattia, permesso, altro cantiere. */
    static final String MOTIVI_ASSENZA = "holiday|sick|leave|other_site";

    /** Meteo della giornata (voce 1.12u): gli stessi valori del meteo del rapportino. */
    static final String METEO = "sunny|cloudy|rain|snow|wind|fog";

    /**
     * Corpo di {@code PUT /api/work-hours/{id}}. {@code role} dice chi scrive: {@code worker} (l'operaio, o il
     * caposquadra per lui) scrive solo i campi {@code worker*} (compresi cassa integrazione proposta e meteo);
     * {@code manager} (il capocantiere) solo {@code manager*}, {@code cigHours}, {@code cigReason} e
     * {@code confirmed}. Gli altri campi vengono ignorati. Con ore di cassa integrazione il motivo è obbligatorio.
     */
    public record Input(
            @NotNull @Pattern(regexp = "worker|manager") String role,
            @NotNull UUID workerId,
            @NotNull UUID siteId,
            @NotNull LocalDate workDate,
            @DecimalMin("0") @DecimalMax("24") BigDecimal workerHours,
            @Size(max = 2000) String workerActivity,
            @DecimalMin("0") @DecimalMax("24") BigDecimal workerCigHours,
            @Pattern(regexp = MOTIVI_CIG) String workerCigReason,
            @Pattern(regexp = METEO) String workerWeather,
            boolean send,
            @DecimalMin("0") @DecimalMax("24") BigDecimal managerHours,
            @Size(max = 2000) String managerActivity,
            @DecimalMin("0") @DecimalMax("24") BigDecimal cigHours,
            @Pattern(regexp = MOTIVI_CIG) String cigReason,
            boolean confirmed,
            @Pattern(regexp = MOTIVI_ASSENZA) String absenceReason) {

        @AssertTrue(message = "Indica il motivo della cassa integrazione")
        public boolean isMotivoCigIndicato() {
            return "manager".equals(role)
                    ? !OraLavoro.positive(cigHours) || cigReason != null
                    : !OraLavoro.positive(workerCigHours) || workerCigReason != null;
        }

        @AssertTrue(message = "Ore lavorate e cassa integrazione insieme non superano 24")
        public boolean isGiornoNonSuperato() {
            BigDecimal ore = "manager".equals(role) ? managerHours : workerHours;
            BigDecimal cig = "manager".equals(role) ? cigHours : workerCigHours;
            return zero(ore).add(zero(cig)).compareTo(BigDecimal.valueOf(24)) <= 0;
        }

        private static BigDecimal zero(BigDecimal n) {
            return n == null ? BigDecimal.ZERO : n;
        }
    }

    /**
     * Persona come la vedono le pagine delle ore: senza costo, telefono né utente collegato. {@code sendsOwnHours}
     * dice solo se ha un utente con cui inviare da sé le ore (voce 1.12f); è valorizzato soltanto nella tabella del
     * capocantiere, altrove è sempre falso.
     */
    public record PersonaOre(UUID id, String kind, String firstName, String lastName, String qualification,
                             String companyName, boolean active, UUID siteId, boolean teamLeader,
                             UUID teamLeaderId, UUID squadId, String squadName, boolean sendsOwnHours) {

        /**
         * Squadra, caposquadra e cantiere sono quelli di oggi (voce 1.12o): chi è in squadra ha il cantiere della
         * squadra e per i membri {@code teamLeaderId} è il caposquadra della squadra; chi non lo è conserva il
         * cantiere salvato nella scheda e non ha squadra.
         */
        static PersonaOre from(Persona p, AppartenenzeSquadra.Squadra s, boolean conUtente) {
            UUID capo = s != null && !p.getId().equals(s.leaderId()) ? s.leaderId() : null;
            return new PersonaOre(p.getId(), p.getKind(), p.getFirstName(), p.getLastName(), p.getQualification(),
                    p.getCompanyName(), p.isActive(), s != null ? s.siteId() : p.getSiteId(), p.isTeamLeader(), capo,
                    s != null ? s.squadId() : null, s != null ? s.nome() : null,
                    conUtente && p.getUserId() != null);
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
        boolean cigDiversa = o.getCigHours() != null && o.getWorkerCigHours() != null
                && (o.getCigHours().compareTo(o.getWorkerCigHours()) != 0
                        || !Objects.equals(o.getCigReason(), o.getWorkerCigReason()));
        return new OraLavoroDto(o.getId(), o.getWorkerId(), o.getSiteId(), o.getWorkDate(), o.getWorkerHours(),
                o.getWorkerActivity(), o.getWorkerCigHours(), o.getWorkerCigReason(), o.getWorkerWeather(),
                o.getWorkerSentAt(),
                o.getManagerHours(), o.getManagerActivity(), o.getCigHours(), o.getCigReason(), o.getAbsenceReason(), o.getConfirmedBy(),
                o.getConfirmedAt(), o.getEnteredBy(), effettive, diverse, o.cigEffettiva(), o.motivoCigEffettivo(),
                cigDiversa, o.getVersion());
    }
}
