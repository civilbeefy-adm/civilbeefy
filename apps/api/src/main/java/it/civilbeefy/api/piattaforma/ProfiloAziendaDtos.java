package it.civilbeefy.api.piattaforma;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;

/** Dati scambiati dal popup «Dati dell'azienda» (utente con {@code company:manage}) e dalle notifiche della console. */
public final class ProfiloAziendaDtos {

    private ProfiloAziendaDtos() {
    }

    /** Ragione sociale (solo lettura: la cambia la console), anagrafica e loghi dell'azienda del chiamante. */
    public record ProfiloAziendaDto(String name, ProfiloDto profile, LoghiDto logos) {
    }

    /** URL firmati di scarico dei due loghi (null se il logo non c'è): scadono, si richiedono a ogni apertura. */
    public record LoghiDto(String vertical, String horizontal) {
    }

    /** Richiesta di caricamento di un logo: tipo MIME e dimensione entrano nella firma dell'URL. */
    public record RichiestaCaricamentoLogo(@NotBlank String mimeType, @Positive long sizeBytes) {
    }

    /** URL firmato su cui il browser carica il file, e chiave da confermare dopo il caricamento. */
    public record UrlCaricamentoLogo(String key, String uploadUrl, Instant expiresAt) {
    }

    /** Conferma del logo caricato: la chiave ricevuta con l'URL di caricamento. */
    public record ConfermaLogo(@NotBlank String key) {
    }

    /** Un campo cambiato: valori prima e dopo (null se il campo era o è rimasto vuoto). */
    public record CampoModificato(String field, String from, String to) {
    }

    /** Avviso per la console: un utente dell'azienda ha modificato i dati. */
    public record NotificaConsoleDto(UUID id, UUID tenantId, String tenantName, String type, String actorName,
                                     List<CampoModificato> changes, Instant createdAt, Instant readAt) {
    }

    /** Ultime notifiche e numero di quelle non lette (la console li interroga a intervalli). */
    public record NotificheConsoleDto(int unread, List<NotificaConsoleDto> items) {
    }
}
