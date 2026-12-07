package it.civilbeefy.api.cantieri;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Regole del cronoprogramma di un cantiere, senza accesso al database: gerarchia, collegamenti e totali dei gruppi. */
final class PianoAttivita {

    /** Livelli massimi di sottoattività sotto una radice. */
    static final int PROFONDITA_MASSIMA = 5;

    private PianoAttivita() {
    }

    /** Date e avanzamento di un gruppo, calcolati dai figli. */
    record Derivati(LocalDate inizio, LocalDate fine, int avanzamento) {
    }

    /**
     * Il padre deve essere un'attività del cantiere che non sia una milestone, non sia l'attività stessa né un suo
     * discendente, e non deve superare {@link #PROFONDITA_MASSIMA} livelli.
     */
    static void verificaPadre(Map<UUID, AttivitaCantiere> tutte, UUID id, UUID parentId) {
        if (parentId == null) {
            return;
        }
        AttivitaCantiere padre = tutte.get(parentId);
        if (padre == null) {
            throw errore("L'attività «dentro a» non esiste in questo cantiere");
        }
        if (padre.isMilestone()) {
            throw errore("Una milestone non può contenere attività");
        }
        int livelli = 1;
        UUID corrente = parentId;
        Set<UUID> visti = new HashSet<>();
        while (corrente != null) {
            if (corrente.equals(id)) {
                throw errore("Un'attività non può stare dentro a sé stessa o a una sua sottoattività");
            }
            if (!visti.add(corrente)) {
                break;
            }
            AttivitaCantiere a = tutte.get(corrente);
            corrente = a == null ? null : a.getParentId();
            if (corrente != null) {
                livelli++;
            }
        }
        if (livelli > PROFONDITA_MASSIMA) {
            throw errore("Al massimo " + PROFONDITA_MASSIMA + " livelli di sottoattività");
        }
    }

    /**
     * Le precedenti devono essere attività dello stesso cantiere, diverse da questa, e i collegamenti non devono
     * chiudere un ciclo (anche passando da più attività). Un id sconosciuto (cancellato altrove) si ignora.
     */
    static void verificaCollegamenti(Map<UUID, AttivitaCantiere> tutte, UUID id, List<Collegamento> nuovi) {
        if (nuovi == null || nuovi.isEmpty()) {
            return;
        }
        Set<UUID> viste = new HashSet<>();
        for (Collegamento c : nuovi) {
            if (c.id().equals(id)) {
                throw errore("Un'attività non dipende da sé stessa");
            }
            if (!viste.add(c.id())) {
                throw errore("Collegamento ripetuto verso la stessa attività");
            }
        }
        // Si risale dalle precedenti: se si torna a `id` c'è un ciclo.
        ArrayDeque<UUID> da = new ArrayDeque<>(viste);
        Set<UUID> visitate = new HashSet<>();
        while (!da.isEmpty()) {
            UUID u = da.pop();
            if (!visitate.add(u)) {
                continue;
            }
            AttivitaCantiere a = tutte.get(u);
            if (a == null) {
                continue;
            }
            for (Collegamento c : a.getLinks()) {
                if (c.id().equals(id)) {
                    throw errore("Dipendenza circolare");
                }
                da.push(c.id());
            }
        }
    }

    /** Inizio più presto, fine più tarda e avanzamento medio pesato sulla durata dei figli. */
    static Derivati derivati(List<AttivitaCantiere> figli) {
        LocalDate inizio = null;
        LocalDate fine = null;
        long peso = 0;
        long somma = 0;
        for (AttivitaCantiere f : figli) {
            if (inizio == null || f.getStartDate().isBefore(inizio)) {
                inizio = f.getStartDate();
            }
            if (fine == null || f.getEndDate().isAfter(fine)) {
                fine = f.getEndDate();
            }
            long giorni = ChronoUnit.DAYS.between(f.getStartDate(), f.getEndDate()) + 1;
            peso += giorni;
            somma += giorni * f.getProgress();
        }
        return new Derivati(inizio, fine, peso == 0 ? 0 : (int) Math.round((double) somma / peso));
    }

    private static ResponseStatusException errore(String messaggio) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, messaggio);
    }
}
