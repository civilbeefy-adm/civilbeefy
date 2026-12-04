package it.civilbeefy.api.accesso;

import java.util.Set;

/** Ruolo personalizzato letto dal provider di identità (ADR 0025): nome breve e codici dei permessi. */
public record RuoloDaProvider(String codice, Set<String> permessi) {
}
