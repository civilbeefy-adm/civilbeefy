package it.civilbeefy.api.cantieri;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Calendario lavorativo di un cantiere come lo vede il client. */
public record CalendarioCantiereDto(UUID siteId, List<Integer> workDays, boolean nationalHolidays,
                                    List<ChiusuraCantiere> closures, long version) {

    /** Calendario predefinito: lunedì-venerdì con le festività nazionali, nessuna chiusura. */
    static CalendarioCantiereDto predefinito(UUID siteId) {
        return new CalendarioCantiereDto(siteId, List.of(1, 2, 3, 4, 5), true, List.of(), 0);
    }

    public record Input(
            @NotEmpty @Size(max = 7) List<@NotNull @Min(1) @Max(7) Integer> workDays,
            boolean nationalHolidays,
            @Size(max = 200) List<@NotNull @Valid ChiusuraCantiere> closures) {
    }

    static CalendarioCantiereDto from(CalendarioCantiere c) {
        return new CalendarioCantiereDto(c.getSiteId(), c.getWorkDays(), c.isNationalHolidays(), c.getClosures(),
                c.getVersion());
    }
}
