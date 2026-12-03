package it.civilbeefy.api.contratti;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

/** Dati dei contratti scambiati con la console (voce 1.3). Le date sono solo informative. */
public final class ContrattiDtos {

    private ContrattiDtos() {
    }

    public record ContrattoInput(@NotBlank @Size(max = 200) String title, LocalDate signedOn, LocalDate startsOn,
                                 LocalDate endsOn, @Size(max = 2000) String notes) {
    }

    public record VersioneDto(UUID id, String fileName, String mimeType, long sizeBytes, String sha256,
                              Instant uploadedAt, String uploadedByName) {
    }

    /** {@code currentFile} è l'ultima versione, o {@code null} se il file non è ancora stato caricato. */
    public record ContrattoDto(UUID id, String title, LocalDate signedOn, LocalDate startsOn, LocalDate endsOn,
                               String notes, Instant createdAt, Instant updatedAt, VersioneDto currentFile,
                               int fileVersions) {
    }

    /**
     * Descrizione del file, uguale alla richiesta dell'URL di caricamento e alla conferma. Il tipo
     * dichiarato è solo informativo: non decide nulla.
     */
    public record FileInput(@NotBlank @Size(max = 255) String fileName, @Size(max = 127) String mimeType,
                            @Positive long sizeBytes,
                            @NotBlank @Pattern(regexp = "[0-9a-fA-F]{64}", message = "SHA-256 di 64 cifre esadecimali")
                            String sha256) {
    }

    public record UrlCaricamentoDto(String url, Map<String, String> headers, Instant expiresAt) {
    }

    public record UrlScaricamentoDto(String url, Instant expiresAt) {
    }
}
