package it.civilbeefy.api.cantieri;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Un'attività nella fotografia di una baseline (voce 1.10d). Le date restano stringhe {@code AAAA-MM-GG}, come nel
 * resto del Gantt; l'id è quello dell'attività al momento del salvataggio (non c'è una chiave esterna: l'attività può
 * sparire dopo la baseline e il confronto la segnala come rimossa).
 */
public record RigaBaseline(
        @NotNull UUID id,
        @NotBlank @Size(max = 200) String name,
        @NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String startDate,
        @NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String endDate) {

    @JsonIgnore
    @AssertTrue(message = "Le date dell'attività non sono valide o la fine precede l'inizio")
    public boolean isPeriodoValido() {
        if (startDate == null || endDate == null) {
            return true;
        }
        try {
            return !LocalDate.parse(endDate).isBefore(LocalDate.parse(startDate));
        } catch (DateTimeParseException e) {
            return false;
        }
    }
}
