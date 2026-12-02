package it.civilbeefy.api.identita;

/** Dati di un nuovo utente di un'azienda. */
public record NuovoUtenteTenant(String username, String email, String firstName, String lastName,
                               java.util.List<String> roles) {
}
