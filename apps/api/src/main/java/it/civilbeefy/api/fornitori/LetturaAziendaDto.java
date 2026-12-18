package it.civilbeefy.api.fornitori;

import jakarta.validation.constraints.Size;

/**
 * Dati di un'azienda letti con l'IA da un documento (voce 1.18a2): proposte da confrontare con la scheda, mai salvate
 * da sole. Ogni campo è null se il documento non lo riporta.
 */
public record LetturaAziendaDto(String name, String category, String vatNumber, String address, String city,
                                String keywords, String contactName, String phone, String email, String pec,
                                String website) {

    /**
     * Cosa leggere: un file ({@code data} in base64 con il suo {@code mimeType}: foto, PDF o fattura XML) oppure un
     * testo copiato da internet ({@code text}).
     */
    public record Richiesta(@Size(max = 100) String mimeType, @Size(max = 14_000_000) String data,
                            @Size(max = 100_000) String text) {
    }
}
