package it.civilbeefy.api.accesso;

import java.util.Set;
import java.util.regex.Pattern;

/**
 * Modello di un ruolo standard (ADR 0035, sezione 5): dati nel codice, rivisti in pull request e testati.
 * Alla creazione dell'azienda si copia in {@code tenant_roles}; la versione sale a ogni cambio dei permessi.
 *
 * @param codice    codice del ruolo nell'azienda, {@code [a-z0-9-]{2,40}}, immutabile
 * @param versione  versione del modello (parte da 1)
 * @param etichetta nome mostrato (max 60 caratteri)
 * @param permessi  codici dei permessi concessi; devono essere nel catalogo (lo verifica un test)
 * @param ambito    ambito sui dati predefinito: {@code all} o {@code assigned}
 */
public record ModelloRuolo(String codice, int versione, String etichetta, Set<String> permessi, String ambito) {

    private static final Pattern CODICE = Pattern.compile("[a-z0-9-]{2,40}");

    public ModelloRuolo {
        if (codice == null || !CODICE.matcher(codice).matches()) {
            throw new IllegalArgumentException("Codice ruolo non valido: " + codice);
        }
        if (versione < 1 || etichetta == null || etichetta.isBlank() || etichetta.length() > 60) {
            throw new IllegalArgumentException("Modello incompleto per il ruolo " + codice);
        }
        if (!"all".equals(ambito) && !"assigned".equals(ambito)) {
            throw new IllegalArgumentException("Ambito non valido per il ruolo " + codice + ": " + ambito);
        }
        permessi = Set.copyOf(permessi);
    }

    static ModelloRuolo di(String codice, String etichetta, Permesso... permessi) {
        return new ModelloRuolo(codice, 1, etichetta,
                java.util.Arrays.stream(permessi).map(Permesso::code).collect(java.util.stream.Collectors.toSet()),
                "all");
    }
}
