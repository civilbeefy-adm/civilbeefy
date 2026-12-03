package it.civilbeefy.api.registroerrori;

import java.time.Instant;
import java.util.UUID;

import it.civilbeefy.api.condiviso.PaginaDto;

public final class RegistroErroriDtos {

    private RegistroErroriDtos() {
    }

    /** Errori uguali (stessa impronta) nel periodo filtrato. */
    public record GruppoErroreDto(String fingerprint, String level, String logger, String messageTemplate,
                                  String exceptionClass, long count, long tenantCount, Instant firstAt,
                                  Instant lastAt) {
    }

    public record OccorrenzaDto(UUID id, Instant occurredAt, String level, UUID tenantId, String tenantName,
                                String requestId) {
    }

    /** Dettaglio di un gruppo: riepilogo, stack trace dell'ultima occorrenza ed elenco delle occorrenze. */
    public record DettaglioGruppoDto(GruppoErroreDto group, String stackTrace, PaginaDto<OccorrenzaDto> occurrences) {
    }
}
