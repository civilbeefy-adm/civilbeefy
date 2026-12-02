package it.civilbeefy.api.identita;

import java.util.List;

/**
 * Ruolo personalizzato di un'azienda: {@code name} è il nome completo {@code <sigla>.<nome breve>},
 * {@code permissions} i codici dei {@link it.civilbeefy.api.accesso.Permesso} che concede.
 */
public record RuoloAziendale(String name, List<String> permissions) {
}
