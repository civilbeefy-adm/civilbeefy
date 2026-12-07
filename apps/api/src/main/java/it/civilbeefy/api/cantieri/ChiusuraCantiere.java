package it.civilbeefy.api.cantieri;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Periodo di chiusura del cantiere (ferie, maltempo), estremi inclusi. Le date restano stringhe {@code AAAA-MM-GG}:
 * così nel JSON del database e nell'API hanno la stessa forma, ordinabile.
 */
public record ChiusuraCantiere(
        @NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String from,
        @NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String to,
        @NotBlank @Size(max = 100) String label) {

    @JsonIgnore
    @AssertTrue(message = "Le date della chiusura non sono valide o la fine precede l'inizio")
    public boolean isPeriodoValido() {
        if (from == null || to == null) {
            return true;
        }
        try {
            return !LocalDate.parse(to).isBefore(LocalDate.parse(from));
        } catch (DateTimeParseException e) {
            return false;
        }
    }
}
