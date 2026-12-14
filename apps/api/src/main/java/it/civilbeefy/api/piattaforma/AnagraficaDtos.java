package it.civilbeefy.api.piattaforma;

import java.time.Instant;
import java.util.UUID;

import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaDto;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Dati dell'anagrafica azienda scambiati con la console. I formati si validano in {@code AnagraficaService}. */
public final class AnagraficaDtos {

    private AnagraficaDtos() {
    }

    public record ProfiloInput(@NotBlank @Size(max = 20) String vatNumber,
                               @Size(max = 20) String taxCode,
                               @NotBlank @Size(max = 255) String email,
                               @Size(max = 10) String sdiCode,
                               @Size(max = 255) String pec,
                               @NotBlank @Size(max = 200) String street,
                               @NotBlank @Pattern(regexp = "\\d{5}", message = "CAP di 5 cifre") String postalCode,
                               @NotBlank @Size(max = 100) String city,
                               @NotBlank @Pattern(regexp = "[A-Za-z]{2}", message = "Sigla di 2 lettere") String province,
                               @NotBlank @Pattern(regexp = "[A-Za-z]{2}", message = "Codice paese di 2 lettere") String country,
                               @Size(max = 2000) String notes) {
    }

    public record ProfiloDto(String vatNumber, String taxCode, String email, String sdiCode, String pec,
                             String street, String postalCode, String city, String province, String country,
                             String notes) {
    }

    public record ContattoInput(@NotBlank @Size(max = 100) String firstName,
                                @NotBlank @Size(max = 100) String lastName,
                                @NotBlank @Size(max = 255) String email,
                                @Size(max = 40) String phone,
                                @Size(max = 100) String jobRole,
                                boolean primary) {
    }

    public record ContattoDto(UUID id, String firstName, String lastName, String email, String phone,
                              String jobRole, boolean primary) {
    }

    /**
     * Elemento dell'elenco aziende: {@code usedUsers} si legge dal provider di identità solo per la pagina richiesta;
     * {@code overdueDays} sono i giorni di ritardo della scadenza non pagata più vecchia (vuoto se in regola).
     */
    public record TenantRiepilogoDto(UUID id, String name, String slug, String status, String vatNumber,
                                     Integer maxUsers, int usedUsers, Instant createdAt, Integer overdueDays) {
    }

    /** Scheda azienda: anagrafica, referenti e licenza. */
    public record SchedaTenantDto(UUID id, String name, String slug, String kind, String status, Instant createdAt,
                                  LicenzaDto license, ProfiloDto profile, java.util.List<ContattoDto> contacts) {
    }

    /** Richiesta di eliminazione definitiva: la ragione sociale va digitata per conferma. */
    public record ConfermaEliminazione(@NotBlank String confirmName) {
    }

    /** Risposta di creazione: la scheda e l'account amministratore con la password provvisoria (mostrata una sola volta). */
    public record TenantCreatoDto(SchedaTenantDto tenant, PiattaformaDtos.UtenteConPassword admin) {
    }
}
