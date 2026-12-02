package it.civilbeefy.api.rilasci;

import java.time.Instant;

/**
 * Ultimi installer Windows pubblicati: setup per l'utente e MSI per il reparto IT. Gli {@code url}
 * sono firmati e a scadenza breve: vanno usati subito, non salvati.
 */
public record RilascioWindowsDto(String version, String commit, Instant date, Pacchetto setup, Pacchetto msi,
                                 Instant expiresAt) {

    public record Pacchetto(String file, long size, String sha256, String url) {
    }

    /** Contenuto di {@code releases/windows/latest.json}; i {@code file} sono relativi a {@code releases/windows/}. */
    public record Manifest(String version, String commit, Instant date, Voce setup, Voce msi) {

        public record Voce(String file, long size, String sha256) {
        }
    }
}
