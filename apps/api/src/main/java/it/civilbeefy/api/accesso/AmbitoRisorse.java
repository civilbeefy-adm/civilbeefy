package it.civilbeefy.api.accesso;

import java.util.Set;
import java.util.UUID;

/** Risorse di un tipo che un utente può vedere: tutte quelle dell'azienda oppure un insieme di id. */
public sealed interface AmbitoRisorse {

    /** Tutte le risorse dell'azienda. */
    record Tutte() implements AmbitoRisorse {
        public static final Tutte INSTANCE = new Tutte();
    }

    /** Solo queste (anche nessuna: insieme vuoto). */
    record Insieme(Set<UUID> id) implements AmbitoRisorse {
        public Insieme {
            id = Set.copyOf(id);
        }
    }

    static AmbitoRisorse tutte() {
        return Tutte.INSTANCE;
    }

    static AmbitoRisorse nessuna() {
        return new Insieme(Set.of());
    }

    default boolean consente(UUID risorsa) {
        return this instanceof Tutte || ((Insieme) this).id().contains(risorsa);
    }
}
