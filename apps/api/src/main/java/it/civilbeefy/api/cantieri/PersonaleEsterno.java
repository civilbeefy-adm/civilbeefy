package it.civilbeefy.api.cantieri;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Personale esterno di un cantiere (voce 1.9f): figure che non accedono a Civil Beefy, solo anagrafica
 * ({@code role}, {@code name}, {@code company}, {@code phone}, {@code email}). Il ruolo è uno di quelli del menu
 * oppure uno già presente nel cantiere (le righe vecchie con un ruolo libero restano modificabili).
 */
final class PersonaleEsterno {

    static final Set<String> RUOLI = Set.of("RUP", "Direttore lavori", "CSE", "CSP", "Collaudatore", "Progettista");

    private static final int MAX_RIGHE = 50;
    private static final int MAX_RUOLO = 100;
    private static final int MAX_TESTO = 200;
    private static final int MAX_TELEFONO = 50;

    private PersonaleEsterno() {
    }

    /** Valida l'elenco e tiene solo i campi noti; {@code esistenti} sono i contatti già salvati nel cantiere. */
    static List<Map<String, Object>> normalizza(List<Map<String, Object>> contatti, List<Map<String, Object>> esistenti) {
        if (contatti.size() > MAX_RIGHE) {
            throw errore("Troppe persone esterne");
        }
        Set<String> ruoliAmmessi = new java.util.HashSet<>(RUOLI);
        if (esistenti != null) {
            for (var e : esistenti) {
                if (e != null && e.get("role") instanceof String r) {
                    ruoliAmmessi.add(r.strip());
                }
            }
        }
        List<Map<String, Object>> esito = new ArrayList<>();
        for (var riga : contatti) {
            if (riga == null) {
                continue;
            }
            String ruolo = testo(riga.get("role"), MAX_RUOLO);
            String nome = testo(riga.get("name"), MAX_TESTO);
            if (ruolo.isEmpty() && nome.isEmpty()) {
                continue;
            }
            if (nome.isEmpty()) {
                throw errore("Il nome della persona esterna è obbligatorio");
            }
            if (!ruoliAmmessi.contains(ruolo)) {
                throw errore("Ruolo non valido");
            }
            Map<String, Object> voce = new LinkedHashMap<>();
            voce.put("role", ruolo);
            voce.put("name", nome);
            aggiungi(voce, "company", testo(riga.get("company"), MAX_TESTO));
            aggiungi(voce, "phone", testo(riga.get("phone"), MAX_TELEFONO));
            aggiungi(voce, "email", testo(riga.get("email"), MAX_TESTO));
            esito.add(voce);
        }
        return esito;
    }

    private static void aggiungi(Map<String, Object> voce, String chiave, String valore) {
        if (!valore.isEmpty()) {
            voce.put(chiave, valore);
        }
    }

    private static String testo(Object o, int massimo) {
        if (o == null) {
            return "";
        }
        if (!(o instanceof String s)) {
            throw errore("Persona esterna non valida");
        }
        String t = s.strip();
        if (t.length() > massimo) {
            throw errore("Persona esterna troppo lunga");
        }
        return t;
    }

    private static ResponseStatusException errore(String messaggio) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, messaggio);
    }
}
