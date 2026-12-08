package it.civilbeefy.api.accesso;

import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Permesso di lettura e di scrittura di ogni entità di dominio a cui si possono appendere
 * allegati e che compare in {@code GET /api/sync/changes}: un'unica mappa, non una per modulo,
 * così {@code SincronizzazioneService} e il controllo per-entità di {@code AllegatoService} non possono
 * finire a dire cose diverse sullo stesso {@code entityType}. Un {@code entityType} assente non
 * è raggiungibile da nessuno (difesa in profondità contro un valore non previsto).
 */
public final class PermessiEntitaDominio {

    /**
     * Permessi di un'entità: basta uno dei codici di {@code read} (o di {@code write}); {@code record} è il
     * controllo di riga facoltativo del modulo (es. le ore: l'operaio vede solo le sue), consultato dopo i permessi.
     */
    public record PermessiEntita(Set<String> read, Set<String> write, ControlloRecord record) {

        public PermessiEntita {
            read = Set.copyOf(read);
            write = Set.copyOf(write);
            record = record == null ? ControlloRecord.TUTTI : record;
        }

        public PermessiEntita(Permesso read, Permesso write) {
            this(Set.of(read.code()), Set.of(write.code()), ControlloRecord.TUTTI);
        }

        /** Vero se l'utente ha uno dei permessi richiesti e il controllo di riga lo consente. */
        public boolean consente(UUID entityId, String utente, Set<String> autorita, boolean scrittura) {
            Set<String> richiesti = scrittura ? write : read;
            return richiesti.stream().anyMatch(autorita::contains)
                    && record.consente(entityId, utente, autorita, scrittura);
        }
    }

    /** Controllo di riga registrato dal modulo di dominio (le dipendenze vanno verso il basso: lo chiama accesso). */
    @FunctionalInterface
    public interface ControlloRecord {

        ControlloRecord TUTTI = (entityId, utente, autorita, scrittura) -> true;

        boolean consente(UUID entityId, String utente, Set<String> autorita, boolean scrittura);
    }

    /**
     * Registro vuoto nella base: ogni modulo di dominio che accetta allegati e compare in
     * {@code GET /api/sync/changes} registra il proprio {@code entityType} con {@link #registra},
     * es. {@code registra("orders", new PermessiEntita(Permesso.ORDERS_READ, Permesso.ORDERS_WRITE))},
     * da un bean di configurazione del modulo (le dipendenze vanno verso il basso: il dominio può
     * chiamare {@code accesso}, non il contrario).
     */
    private static final Map<String, PermessiEntita> BY_ENTITY_TYPE = new ConcurrentHashMap<>();

    private PermessiEntitaDominio() {
    }

    /** Registra (o sostituisce) i permessi di un'entità di dominio. */
    public static void registra(String entityType, PermessiEntita permissions) {
        BY_ENTITY_TYPE.put(entityType, permissions);
    }

    /** Null se {@code entityType} non è un'entità di dominio conosciuta. */
    public static PermessiEntita of(String entityType) {
        return BY_ENTITY_TYPE.get(entityType);
    }
}
