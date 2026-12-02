package it.civilbeefy.api.accesso;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Permesso di lettura e di scrittura di ogni entità di dominio a cui si possono appendere
 * allegati e che compare in {@code GET /api/sync/changes}: un'unica mappa, non una per modulo,
 * così {@code SincronizzazioneService} e il controllo per-entità di {@code AllegatoService} non possono
 * finire a dire cose diverse sullo stesso {@code entityType}. Un {@code entityType} assente non
 * è raggiungibile da nessuno (difesa in profondità contro un valore non previsto).
 */
public final class PermessiEntitaDominio {

    public record PermessiEntita(Permesso read, Permesso write) {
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
