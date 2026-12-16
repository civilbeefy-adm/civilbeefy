package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Elenco unico delle voci di menu che si possono concedere ai ruoli (una per pagina o sottomenu). Per ogni voce
 * esistono due permessi del catalogo: {@code <chiave>:view} (la voce compare e si consulta) e
 * {@code <chiave>:edit} (si può anche modificare; implica {@code view}). La chiave è il contratto con il
 * frontend ({@code menu.config.ts}) e con i ruoli già salvati: una volta pubblicata non cambia.
 *
 * <p>Le voci già legate a un permesso con endpoint ({@code users:manage}, {@code roles:manage},
 * {@code notifications:send}, {@code assistant:use}, {@code attachments:*}) non sono qui: restano i loro permessi.
 * Finché il modulo di una voce non esiste i due permessi decidono solo cosa mostra il menu
 * ({@link DefinizionePermesso#soloInterfaccia()}).
 */
public final class VociMenu {

    /** Insieme delle voci che un ruolo operativo riceve insieme: serve a scrivere i modelli, non è nel catalogo. */
    public enum Area {
        /** Numeri, costi, contabilità, fatture: la direzione. */
        DIREZIONE,
        /** Coordinamento del cantiere: personale, inventario, DDT, rapportini, archivio contratti. */
        COORDINAMENTO,
        /** Chi lavora in cantiere: ore, ferie, carica DDT, materiale usato. */
        LAVORO,
        /** «La mia squadra» del caposquadra. */
        SQUADRA,
        /** Consultazione dei dati di cantiere: cantieri, Gantt e WBS, richieste di offerta, ore e gasolio. */
        CANTIERE
    }

    /**
     * Una voce di menu.
     *
     * @param chiave    prefisso dei due codici, {@code [a-z][a-z0-9-]*}
     * @param modulo    gruppo del menu (titolo della sezione nell'editor dei ruoli)
     * @param etichetta nome della voce, come nel menu (con il sottomenu se c'è)
     * @param area      area di appartenenza, per i modelli di ruolo
     */
    public record Voce(String chiave, String modulo, String etichetta, Area area) {

        public String vedere() {
            return chiave + ":view";
        }

        public String modificare() {
            return chiave + ":edit";
        }
    }

    public static final List<Voce> TUTTE = List.of(
            new Voce("home-oggi", "home", "Operativa di oggi", Area.DIREZIONE),
            new Voce("home-numeri", "home", "Numeri", Area.DIREZIONE),
            new Voce("home-costi", "home", "Costi operativi", Area.DIREZIONE),

            new Voce("cantieri-elenco", "cantieri", "Elenco cantieri", Area.CANTIERE),
            new Voce("cantieri-dati", "cantieri", "Scheda cantiere · Dati e semaforo", Area.CANTIERE),
            new Voce("cantieri-nomine", "cantieri", "Scheda cantiere · Nomine", Area.CANTIERE),
            new Voce("cantieri-contatti", "cantieri", "Scheda cantiere · Personale esterno", Area.CANTIERE),

            new Voce("maestranze-ore", "maestranze", "Gestione squadre, le mie ore", Area.LAVORO),
            new Voce("maestranze-ferie", "maestranze", "Ferie e malattia", Area.LAVORO),
            new Voce("maestranze-squadra", "maestranze", "Gestione squadre, ore della squadra", Area.SQUADRA),
            new Voce("maestranze-personale", "maestranze", "Gestione squadre, ore della ditta", Area.COORDINAMENTO),
            new Voce("maestranze-subappalto", "maestranze", "Subappalto e cottimo", Area.COORDINAMENTO),
            new Voce("maestranze-elenco", "maestranze", "Elenco personale", Area.COORDINAMENTO),
            new Voce("maestranze-richieste", "maestranze", "Richieste", Area.COORDINAMENTO),

            new Voce("attrezzature-ore", "attrezzature", "Ore attrezzature", Area.CANTIERE),
            new Voce("attrezzature-inventario", "attrezzature", "Inventario di cantiere", Area.COORDINAMENTO),
            new Voce("attrezzature-noleggi", "attrezzature", "Noleggi e acquisti", Area.COORDINAMENTO),
            new Voce("attrezzature-parco", "attrezzature", "Parco di proprietà", Area.COORDINAMENTO),
            new Voce("attrezzature-gasolio", "attrezzature", "Registro gasolio", Area.CANTIERE),
            new Voce("attrezzature-segnalazioni", "attrezzature", "Segnalazioni", Area.COORDINAMENTO),

            new Voce("rapportini-giorno", "rapportini", "Rapportino del giorno", Area.COORDINAMENTO),
            new Voce("rapportini-lista", "rapportini", "Lista da fare", Area.COORDINAMENTO),
            new Voce("rapportini-archivio", "rapportini", "Archivio rapportini", Area.COORDINAMENTO),

            new Voce("materiali-elenco", "materiali", "Elenco materiali", Area.COORDINAMENTO),
            new Voce("materiali-ddt", "materiali", "DDT", Area.COORDINAMENTO),
            new Voce("materiali-carica-ddt", "materiali", "Carica DDT", Area.LAVORO),
            new Voce("materiali-usato", "materiali", "Materiale usato", Area.LAVORO),

            new Voce("fornitori-indagine", "fornitori", "Indagine di mercato", Area.COORDINAMENTO),
            new Voce("fornitori-offerte", "fornitori", "Richieste di offerta", Area.CANTIERE),
            new Voce("fornitori-fatture", "fornitori", "Fatture manutenzioni", Area.DIREZIONE),

            new Voce("contabilita-costi", "contabilità", "Costi industriali", Area.DIREZIONE),
            new Voce("contabilita-attiva", "contabilità", "Contabilità attiva", Area.DIREZIONE),
            new Voce("contabilita-passiva", "contabilità", "Contabilità passiva", Area.DIREZIONE),
            new Voce("contabilita-situazione", "contabilità", "Situazione cantiere", Area.DIREZIONE),

            new Voce("gantt-diagramma", "gantt e WBS", "Gantt", Area.CANTIERE),
            new Voce("gantt-confronto", "gantt e WBS", "Confronto", Area.CANTIERE),
            new Voce("gantt-wbs", "gantt e WBS", "WBS", Area.CANTIERE),

            new Voce("archivio-contratti", "archivio", "Contrattualistica", Area.COORDINAMENTO),
            new Voce("archivio-stazione-appaltante", "archivio", "Stazione appaltante", Area.COORDINAMENTO));

    private VociMenu() {
    }

    /** Codici delle voci di un'area, solo «vedere» (consultazione). */
    public static Set<String> consultazione(Area... aree) {
        return codici(false, aree);
    }

    /** Codici delle voci di un'area con «modificare» e, come si salvano nei ruoli, anche «vedere» (che implica). */
    public static Set<String> modifica(Area... aree) {
        Set<String> risultato = new java.util.HashSet<>(codici(true, aree));
        risultato.addAll(codici(false, aree));
        return risultato;
    }

    /** Ogni codice di ogni voce (vedere e modificare). */
    public static Set<String> tutti() {
        return TUTTE.stream().flatMap(v -> Stream.of(v.vedere(), v.modificare())).collect(Collectors.toSet());
    }

    private static Set<String> codici(boolean modifica, Area... aree) {
        Set<Area> richieste = Set.of(aree);
        return TUTTE.stream().filter(v -> richieste.contains(v.area()))
                .map(v -> modifica ? v.modificare() : v.vedere()).collect(Collectors.toSet());
    }
}
