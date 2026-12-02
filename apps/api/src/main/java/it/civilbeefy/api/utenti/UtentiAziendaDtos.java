package it.civilbeefy.api.utenti;

import java.util.List;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Contratto REST della gestione utenti da parte dell'azienda (ADR 0027). L'azienda non compare mai: viene dal token. */
public final class UtentiAziendaDtos {

    /** Nome utente come lo accetta il provider di identità (senza spazi). */
    static final String USERNAME = "^[a-zA-Z0-9._@-]{3,60}$";

    private UtentiAziendaDtos() {
    }

    /** Invito: i ruoli seguono le regole della console (un ruolo d'account e/o uno di sito, più i personalizzati). */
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

    /** Ruolo personalizzato dell'azienda: {@code name} è il nome completo da assegnare agli utenti. */
    public record RuoloPersonalizzato(String name, List<String> permissions) {
    }

    /** Ruoli assegnabili: i base (codici di {@code Ruolo}, con il gruppo) e quelli dell'azienda. */
    public record RuoliDisponibili(List<RuoloBase> base, List<RuoloPersonalizzato> custom) {
    }

    /** {@code group}: {@code account} o {@code site}. */
    public record RuoloBase(String code, String group) {
    }
}
