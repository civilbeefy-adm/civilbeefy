package it.civilbeefy.api.rilasci;

import java.time.Instant;

/**
 * Ultimo APK pubblicato. {@code url} è firmato e a scadenza breve: va usato subito, non salvato.
 * {@code file} è il solo nome del file (es. {@code civilbeefy.apk}).
 */
public record RilascioAndroidDto(String version, String commit, Instant date, String file, long size,
                                 String sha256, String url, Instant expiresAt) {

    /**
     * Contenuto di {@code releases/android/latest.json}, scritto da
     * .github/scripts/pubblica-rilascio-s3.sh. {@code file} è relativo a {@code releases/android/}
     * (es. {@code <commit>/civilbeefy.apk}).
     */
    public record Manifest(String version, String commit, Instant date, String file, long size, String sha256) {
    }
}
