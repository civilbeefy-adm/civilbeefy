package it.civilbeefy.api.cantieri;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Nomine di un cantiere (voce 1.9c): {@code incarico → { name, user_id? }}. Il vecchio formato {@code incarico → nome}
 * resta leggibile: in scrittura ogni valore diventa un oggetto, e una nomina senza nome né utente viene tolta.
 * Un {@code user_id} deve essere una persona della rubrica dell'azienda.
 */
final class Nomine {

    /** Incarico dal quale si ricava il responsabile del cantiere (ambito «assegnati»). */
    static final String CAPOCANTIERE = "capocantiere";

    private static final int MAX_NOME = 200;
    private static final int MAX_UTENTE = 100;

    private Nomine() {
    }

    /** Valida e riporta le nomine al formato corrente; {@code utentiValidi} sono i {@code sub} della rubrica. */
    static Map<String, Object> normalizza(Map<String, Object> nomine, Set<String> utentiValidi) {
        Map<String, Object> esito = new LinkedHashMap<>();
        for (var e : nomine.entrySet()) {
            String chiave = e.getKey();
            if (chiave == null || !chiave.matches("[a-z][a-z0-9_]{0,39}")) {
                throw errore("Incarico non valido");
            }
            String nome;
            String utente = null;
            if (e.getValue() == null) {
                continue;
            } else if (e.getValue() instanceof String s) {
                nome = s;
            } else if (e.getValue() instanceof Map<?, ?> m) {
                nome = testo(m.get("name"));
                utente = testo(m.get("user_id"));
            } else {
                throw errore("Nomina non valida");
            }
            nome = nome == null ? "" : nome.strip();
            utente = utente == null || utente.isBlank() ? null : utente.strip();
            if (nome.length() > MAX_NOME || (utente != null && utente.length() > MAX_UTENTE)) {
                throw errore("Nomina troppo lunga");
            }
            if (utente != null && !utentiValidi.contains(utente)) {
                throw errore("Utente non trovato");
            }
            if (nome.isEmpty() && utente == null) {
                continue;
            }
            Map<String, Object> voce = new LinkedHashMap<>();
            voce.put("name", nome);
            if (utente != null) {
                voce.put("user_id", utente);
            }
            esito.put(chiave, voce);
        }
        return esito;
    }

    /** Utente del capocantiere nominato, se è una persona della rubrica. */
    static String utenteCapocantiere(Map<String, Object> nomine) {
        return nomine.get(CAPOCANTIERE) instanceof Map<?, ?> m && m.get("user_id") instanceof String s ? s : null;
    }

    private static String testo(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof String s) {
            return s;
        }
        throw errore("Nomina non valida");
    }

    private static ResponseStatusException errore(String messaggio) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, messaggio);
    }
}
