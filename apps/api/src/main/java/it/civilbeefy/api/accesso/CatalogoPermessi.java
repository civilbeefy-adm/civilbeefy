package it.civilbeefy.api.accesso;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Component;

/**
 * Catalogo di tutti i permessi dell'applicazione: l'unione dei {@link ContributoCatalogo} dei moduli.
 * Fallisce all'avvio se un codice è duplicato o se un permesso ne implica uno inesistente.
 */
@Component
public class CatalogoPermessi {

    private final Map<String, DefinizionePermesso> perCodice;
    private final List<DefinizionePermesso> ordinati;

    public CatalogoPermessi(List<ContributoCatalogo> contributi) {
        Map<String, DefinizionePermesso> mappa = new LinkedHashMap<>();
        contributi.stream()
                .flatMap(c -> c.permessi().stream())
                .sorted(Comparator.comparing(DefinizionePermesso::modulo).thenComparing(DefinizionePermesso::codice))
                .forEach(p -> {
                    if (mappa.putIfAbsent(p.codice(), p) != null) {
                        throw new IllegalStateException("Permesso dichiarato più volte nel catalogo: " + p.codice());
                    }
                });
        mappa.values().forEach(p -> p.implica().forEach(implicato -> {
            if (!mappa.containsKey(implicato)) {
                throw new IllegalStateException(
                        "Il permesso " + p.codice() + " implica un permesso inesistente: " + implicato);
            }
        }));
        this.perCodice = Map.copyOf(mappa);
        this.ordinati = List.copyOf(mappa.values());
    }

    /** Tutti i permessi, ordinati per modulo e codice. */
    public List<DefinizionePermesso> tutti() {
        return ordinati;
    }

    public Optional<DefinizionePermesso> trova(String codice) {
        return Optional.ofNullable(perCodice.get(codice));
    }

    public boolean contiene(String codice) {
        return perCodice.containsKey(codice);
    }

    /** I permessi dati più quelli che implicano (modificare implica vedere); i codici sconosciuti si scartano. */
    public java.util.Set<String> conImplicati(java.util.Set<String> codici) {
        java.util.Set<String> risultato = new java.util.TreeSet<>();
        java.util.ArrayDeque<String> daVedere = new java.util.ArrayDeque<>(codici);
        while (!daVedere.isEmpty()) {
            String codice = daVedere.poll();
            DefinizionePermesso d = perCodice.get(codice);
            if (d != null && risultato.add(codice)) {
                daVedere.addAll(d.implica());
            }
        }
        return risultato;
    }
}
