package it.civilbeefy.api.utenti;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.identita.UtenteTenant;
import jakarta.validation.Valid;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Contratto REST della gestione utenti da parte dell'azienda (ADR 0027). L'azienda non compare mai: viene dal token. */
public final class UtentiAziendaDtos {

    private UtentiAziendaDtos() {
    }

    /**
     * Invito: i ruoli sono codici di ruoli dell'azienda (database, ADR 0035); un utente può averne più d'uno.
     * {@code sendInvite} falso crea l'utente senza mandare l'email (si manda poi dall'elenco); assente = sì.
     */
    public record InvitoInput(@NotBlank @Email @Size(max = 255) String email,
                              @NotBlank @Size(max = 100) String firstName,
                              @NotBlank @Size(max = 100) String lastName,
                              @NotEmpty List<@NotBlank String> roles,
                              Boolean sendInvite) {
    }

    /** Utente nell'elenco: {@code invitedAt} è l'ultima email d'invito partita, {@code null} se mai mandata. */
    public record UtenteElenco(String id, String username, String email, String firstName, String lastName,
                               boolean enabled, List<String> roles, Instant createdAt, Instant invitedAt) {

        static UtenteElenco da(UtenteTenant u, Instant invitedAt) {
            return new UtenteElenco(u.id(), u.username(), u.email(), u.firstName(), u.lastName(), u.enabled(),
                    u.roles(), u.createdAt(), invitedAt);
        }
    }

    /** Importazione da file (voce 2.11c): le righe già controllate nel browser; si creano in background. */
    public record ImportazioneInput(@Size(max = 255) String fileName,
                                    @NotEmpty @Size(max = 500) List<@NotNull @Valid RigaImportazione> rows) {
    }

    /** Una riga da importare: come l'invito, senza email d'invito. */
    public record RigaImportazione(@NotBlank @Email @Size(max = 255) String email,
                                   @NotBlank @Size(max = 100) String firstName,
                                   @NotBlank @Size(max = 100) String lastName,
                                   @NotEmpty List<@NotBlank String> roles) {
    }

    /**
     * Un'importazione dello storico. {@code status}: {@code running} o {@code done}; i contatori dicono quante
     * righe sono state create, sono andate in errore o aspettano ancora.
     */
    public record Importazione(UUID id, String fileName, String status, int total, int created, int errors,
                               int pending, String createdByName, Instant createdAt, Instant finishedAt) {
    }

    /** Esito di una riga: {@code pending}, {@code created} (con {@code userId}) o {@code error} (con il motivo). */
    public record RigaImportata(int position, String email, String firstName, String lastName, List<String> roles,
                                String status, String error, String userId, Instant processedAt) {
    }

    /** Un'importazione con l'esito di ogni riga. */
    public record DettaglioImportazione(Importazione importazione, List<RigaImportata> rows) {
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
