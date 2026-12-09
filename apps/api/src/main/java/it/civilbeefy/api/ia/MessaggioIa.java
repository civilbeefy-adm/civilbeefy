package it.civilbeefy.api.ia;

import java.util.List;

/**
 * Messaggio di una conversazione con l'assistente. {@code attachments}: immagini o PDF da far leggere al modello
 * (es. la foto di un DDT); li aggiunge solo il codice del server, mai il client dell'assistente.
 */
public record MessaggioIa(Ruolo role, String content, List<AllegatoIa> attachments) {

    public MessaggioIa {
        attachments = attachments == null ? List.of() : List.copyOf(attachments);
    }

    public MessaggioIa(Ruolo role, String content) {
        this(role, content, List.of());
    }

    /** File da far leggere al modello: tipo MIME ({@code image/jpeg}, {@code application/pdf}…) e byte. */
    public record AllegatoIa(String mimeType, byte[] data) {
    }

    public enum Ruolo {
        SYSTEM,
        USER,
        ASSISTANT,
        TOOL
    }
}
