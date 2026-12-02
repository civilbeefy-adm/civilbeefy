package it.civilbeefy.api.identita;

import java.time.Instant;

/** Utente di un'azienda come lo vede la console (nessuna credenziale). */
public record UtenteTenant(String id, String username, String email, String firstName, String lastName,
                         boolean enabled, java.util.List<String> roles, Instant createdAt) {
}
