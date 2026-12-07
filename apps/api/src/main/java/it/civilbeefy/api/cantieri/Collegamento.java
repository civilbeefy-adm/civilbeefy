package it.civilbeefy.api.cantieri;

import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * Collegamento di un'attività alla sua precedente: {@code FS} fine-inizio, {@code SS} inizio-inizio,
 * {@code FF} fine-fine, {@code SF} inizio-fine, con un ritardo in giorni (negativo = anticipo).
 */
public record Collegamento(
        @NotNull UUID id,
        @NotNull @Pattern(regexp = "FS|SS|FF|SF") String type,
        @Min(-365) @Max(365) int lag) {
}
