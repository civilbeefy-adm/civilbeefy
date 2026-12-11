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

/** Rapportino del giorno come lo vede il client (voce 1.13a). Nessun costo: solo presenti, ore e lavorazioni. */
public record RapportinoDto(UUID id, UUID siteId, LocalDate reportDate, String weather, BigDecimal temperature,
                            String weatherNote, String notes, String status, String closedBy, Instant closedAt,
                            long version) {

    /**
     * Corpo di {@code PUT /api/daily-reports/{id}}. {@code status = closed} chiude il rapportino (e fotografa i
     * presenti), {@code open} lo riapre. Un rapportino chiuso si può solo riaprire.
     */
    public record Input(
            @NotNull UUID siteId,
            @NotNull LocalDate reportDate,
            @Pattern(regexp = "sunny|cloudy|rain|snow|wind|fog") String weather,
            @DecimalMin("-40") @DecimalMax("60") BigDecimal temperature,
            @Size(max = 500) String weatherNote,
            @Size(max = 4000) String notes,
            @NotNull @Pattern(regexp = "open|closed") String status) {
    }

    /** Lavorazioni di un gruppo del rapportino. */
    public record Lavorazione(UUID id, UUID reportId, String groupKind, String groupKey, String description,
                              long version) {

        static Lavorazione from(LavorazioneRapportino l) {
            return new Lavorazione(l.getId(), l.getReportId(), l.getGroupKind(), l.getGroupKey(), l.getDescription(),
                    l.getVersion());
        }
    }

    /**
     * Corpo di {@code PUT /api/daily-report-works/{id}}. Porta cantiere, giorno e id del rapportino, così la prima
     * lavorazione scritta offline crea anche il rapportino se non esiste ancora.
     */
    public record LavorazioneInput(
            @NotNull UUID reportId,
            @NotNull UUID siteId,
            @NotNull LocalDate reportDate,
            @NotNull @Pattern(regexp = "team|person|company") String groupKind,
            @NotBlank @Size(max = 200) String groupKey,
            @Size(max = 4000) String description) {
    }

    /** Una persona presente: ore effettive (del capocantiere se ci sono, altrimenti dell'operaio). */
    public record Presente(UUID workerId, String name, String qualification, BigDecimal hours, BigDecimal cigHours,
                           boolean confirmed) {
    }

    /**
     * Un gruppo di presenti: squadra della ditta, persona della ditta senza squadra o ditta in subappalto e cottimo.
     * {@code suggestion} raccoglie le lavorazioni scritte nelle ore del giorno (per «Inserisci nel rapportino»).
     */
    public record Gruppo(String kind, String key, String label, List<Presente> people, BigDecimal hours,
                         BigDecimal cigHours, String suggestion) {
    }

    public record Cantiere(UUID id, String code, String name) {
    }

    /**
     * Risposta di {@code GET /api/daily-reports/day}: il rapportino (null se nessuno l'ha ancora iniziato), i gruppi
     * dei presenti (dalle ore se aperto, dalla fotografia se chiuso), le lavorazioni, le ore non ancora confermate e i racconti (1.13b).
     */
    public record Giorno(Cantiere site, LocalDate date, RapportinoDto report, List<Gruppo> groups,
                         List<Lavorazione> works, int unconfirmed, List<RaccontoDto> dictations) {
    }

    /** Un giorno dell'archivio: {@code status} è {@code open}, {@code closed} o {@code missing} (ore senza rapportino). */
    public record Riepilogo(LocalDate date, UUID reportId, String status, String weather, int people,
                            BigDecimal hours) {
    }

    public record Archivio(Cantiere site, List<Riepilogo> days) {
    }

    static RapportinoDto from(Rapportino r) {
        return new RapportinoDto(r.getId(), r.getSiteId(), r.getReportDate(), r.getWeather(), r.getTemperature(),
                r.getWeatherNote(), r.getNotes(), r.getStatus(), r.getClosedBy(), r.getClosedAt(), r.getVersion());
    }
}
