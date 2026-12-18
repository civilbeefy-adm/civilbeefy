package it.civilbeefy.api.fornitori;

import java.time.Instant;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Messaggio o passaggio di stato di una richiesta di offerta (voce 1.18b). */
public record EventoRichiestaDto(UUID id, UUID requestId, String kind, String text, String statusTo, String author,
                                 String authorName, Instant createdAt, long version) {

    /** Un messaggio nuovo: i passaggi di stato li scrive solo l'API. */
    public record Input(@NotNull UUID requestId, @NotBlank @Size(max = 4000) String text) {
    }

    static EventoRichiestaDto from(EventoRichiesta e) {
        return new EventoRichiestaDto(e.getId(), e.getRequestId(), e.getKind(), e.getText(), e.getStatusTo(),
                e.getAuthor(), e.getAuthorName(), e.getCreatedAt(), e.getVersion());
    }
}
