package it.civilbeefy.api.piattaforma;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;

/** Dati scambiati dal popup «Dati dell'azienda» (utente con {@code company:manage}) e dalle notifiche della console. */
public final class ProfiloAziendaDtos {

    private ProfiloAziendaDtos() {
    }

    /** Ragione sociale (solo lettura: la cambia la console) e anagrafica dell'azienda del chiamante. */
    public record ProfiloAziendaDto(String name, ProfiloDto profile) {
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
