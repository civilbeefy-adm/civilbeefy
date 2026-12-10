package it.civilbeefy.api.utenti;

import java.util.List;
import java.util.Map;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Contratto REST della gestione utenti da parte dell'azienda (ADR 0027). L'azienda non compare mai: viene dal token. */
public final class UtentiAziendaDtos {

    /** Nome utente come lo accetta il provider di identità (senza spazi). */
    static final String USERNAME = "^[a-zA-Z0-9._@-]{3,60}$";

    private UtentiAziendaDtos() {
    }

    /** Invito: i ruoli sono codici di ruoli dell'azienda (database, ADR 0035); un utente può averne più d'uno. */
    public record InvitoInput(@NotBlank @Pattern(regexp = USERNAME) String username,
                              @NotBlank @Email @Size(max = 255) String email,
                              @NotBlank @Size(max = 100) String firstName,
                              @NotBlank @Size(max = 100) String lastName,
                              @NotEmpty List<@NotBlank String> roles) {
    }

    /**
     * Esito dell'invito: l'utente è sempre creato; se la posta non è partita {@code invitoInviato} è falso e
     * {@code errore} dice perché (l'invito si reinvia da {@code POST /api/users/{id}/invite}).
     */
    public record EsitoInvito(it.civilbeefy.api.identita.UtenteTenant user, boolean invitoInviato, String errore) {
    }

    /** Campi assenti = invariati. {@code roles}, se presente, sostituisce i ruoli dell'utente. */
    public record AggiornamentoInput(Boolean enabled, List<@NotBlank String> roles) {
    }

    /**
     * Ruolo dell'azienda assegnabile agli utenti, dal database.
     *
     * @param kind {@code system}, {@code standard} o {@code custom}
     */
    public record RuoloDisponibile(String code, String label, String kind) {
    }

    /**
     * Richiesta di suggerimento per l'importazione da file: solo i titoli delle colonne, poche righe di esempio e i
     * valori distinti della colonna del ruolo (nessun altro dato del file).
     */
    public record RichiestaSuggerimento(@NotEmpty @Size(max = 60) List<@NotNull @Size(max = 100) String> headers,
                                        @Size(max = 3) List<@NotNull @Size(max = 60) List<@NotNull @Size(max = 100) String>> sample,
                                        @Size(max = 60) List<@NotNull @Size(max = 100) String> roleValues) {
    }

    /**
     * Associazione proposta dall'assistente: indici delle colonne (da 0, {@code null} = nessuna) e, per i valori della
     * colonna del ruolo, il codice del ruolo dell'azienda. È solo un suggerimento: l'utente lo conferma o lo corregge.
     */
    public record SuggerimentoMappatura(Integer email, Integer firstName, Integer lastName, Integer fullName,
                                        boolean surnameFirst, Integer username, Integer role,
                                        Map<String, String> roles) {
    }
}
