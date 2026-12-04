package it.civilbeefy.api.piattaforma;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.identita.UtenteTenant;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Dati scambiati con la console di piattaforma. */
public final class PiattaformaDtos {

    private PiattaformaDtos() {
    }

    /** Sigla dell'azienda: minuscole, cifre e trattini. */
    static final String SLUG = "^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$";
    /** Nome utente come lo accetta il provider di identità (senza spazi). */
    static final String USERNAME = "^[a-zA-Z0-9._@-]{3,60}$";

    public record AmministratoreDto(String id, String name, String email) {
    }

    public record LicenzaDto(String plan, int maxUsers, Set<String> features, int aiQuotaMonthly,
                             Instant validFrom, Instant validUntil) {
    }

    public record TenantDto(UUID id, String name, String slug, String kind, String status, Instant createdAt,
                            LicenzaDto license) {
    }

    public record LicenzaInput(@NotBlank @Size(max = 40) String plan,
                               @Min(1) @Max(100000) int maxUsers,
                               @NotNull Set<@NotBlank String> features,
                               @Min(0) @Max(10_000_000) int aiQuotaMonthly,
                               Instant validUntil) {
    }

    public record NuovoTenantInput(@NotNull UUID id,
                                 @NotBlank @Size(max = 200) String name,
                                 @NotBlank @Pattern(regexp = SLUG) String slug,
                                 @NotNull @Valid LicenzaInput license,
                                 @NotNull @Valid AnagraficaDtos.ProfiloInput profile,
                                 @NotEmpty @Valid List<AnagraficaDtos.ContattoInput> contacts) {
    }

    public record AggiornamentoTenant(@NotBlank @Size(max = 200) String name,
                               @NotBlank @Pattern(regexp = "active|suspended|archived") String status) {
    }

    /**
     * {@code roles}: codici validi per {@link it.civilbeefy.api.accesso.Ruolo}, al più uno d'account e uno di
     * sito (verificato in {@code PiattaformaService}).
     */
    public record NuovoUtenteInput(@NotBlank @Pattern(regexp = USERNAME) String username,
                               @NotBlank @Email @Size(max = 255) String email,
                               @NotBlank @Size(max = 100) String firstName,
                               @NotBlank @Size(max = 100) String lastName,
                               @NotEmpty List<@NotBlank String> roles) {
    }

    /** {@code roles}, se presente: stesse regole di {@link NuovoUtenteInput}; sostituisce i ruoli dell'utente. */
    public record AggiornamentoUtente(Boolean enabled, List<@NotBlank String> roles) {
    }

    /** Risposta di creazione o reset: la password provvisoria si mostra una sola volta e non viene salvata. */
    public record UtenteConPassword(UtenteTenant user, String temporaryPassword) {
    }

    public record ReimpostaPassword(String temporaryPassword) {
    }

    public record AuditDto(UUID id, String actorName, String action, Map<String, Object> details, Instant createdAt) {
    }

    /** Funzionalità, ruoli base e permessi (codici: le etichette stanno nel frontend) tra cui scegliere. */
    public record Catalog(List<String> features, List<String> roles, List<String> permissions) {
    }

    /** Permessi concessi da un ruolo personalizzato: codici di {@link it.civilbeefy.api.accesso.Permesso}. */
    public record RuoloInput(@NotEmpty Set<@NotBlank String> permissions) {
    }

    /** Ruolo personalizzato di un'azienda: {@code name} è il nome breve, senza la sigla dell'azienda. */
    public record RuoloDto(String name, List<String> permissions) {
    }

    /** Conferma esplicita del rimedio di emergenza (ruolo di sistema a un utente): {@code confirm} deve essere vero. */
    public record ConfermaRimedio(@jakarta.validation.constraints.AssertTrue(message = "Serve la conferma esplicita") boolean confirm) {
    }

    /** Esito del rimedio: {@code false} se l'utente era già titolare del ruolo di sistema (nessuna modifica). */
    public record EsitoRimedio(boolean assigned) {
    }
}
