package it.civilbeefy.api.condiviso;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Legge i calendari lavorativi dei cantieri ({@code site_calendars}, voce 1.10c) per i calcoli che contano i giorni
 * lavorativi, come i costi dei noleggi (voce 1.16f). Un cantiere senza calendario salvato usa quello predefinito.
 * Gira nella transazione del chiamante, quindi sotto la RLS del tenant corrente.
 */
@Component
public class CalendariCantieri {

    private static final TypeReference<List<Integer>> GIORNI = new TypeReference<>() { };

    private final NamedParameterJdbcTemplate jdbc;
    private final ObjectMapper json;

    public CalendariCantieri(NamedParameterJdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** Il calendario di ogni cantiere richiesto (quello predefinito se il cantiere non ne ha uno). */
    public Map<UUID, CalendarioLavorativo> perCantieri(UUID tenantId, Collection<UUID> cantieri) {
        Map<UUID, CalendarioLavorativo> esito = new HashMap<>();
        Set<UUID> richiesti = new HashSet<>(cantieri);
        richiesti.remove(null);
        if (!richiesti.isEmpty()) {
            jdbc.query("""
                    SELECT site_id, work_days::text, national_holidays, closures::text FROM site_calendars
                    WHERE tenant_id = :t AND site_id IN (:s) AND deleted_at IS NULL
                    """, new MapSqlParameterSource("t", tenantId).addValue("s", richiesti), rs -> {
                esito.put(rs.getObject(1, UUID.class),
                        leggi(rs.getString(2), rs.getBoolean(3), rs.getString(4)));
            });
        }
        richiesti.forEach(id -> esito.putIfAbsent(id, CalendarioLavorativo.PREDEFINITO));
        return esito;
    }

    public CalendarioLavorativo perCantiere(UUID tenantId, UUID cantiere) {
        return cantiere == null ? CalendarioLavorativo.PREDEFINITO
                : perCantieri(tenantId, List.of(cantiere)).get(cantiere);
    }

    private CalendarioLavorativo leggi(String giorni, boolean festivi, String chiusure) {
        try {
            List<CalendarioLavorativo.Chiusura> periodi = new ArrayList<>();
            for (JsonNode c : json.readTree(chiusure == null ? "[]" : chiusure)) {
                periodi.add(new CalendarioLavorativo.Chiusura(LocalDate.parse(c.path("from").asText()),
                        LocalDate.parse(c.path("to").asText())));
            }
            return new CalendarioLavorativo(new HashSet<>(json.readValue(giorni, GIORNI)), festivi, periodi);
        } catch (Exception e) {
            // Calendario illeggibile (non dovrebbe succedere: l'API lo valida): meglio il predefinito che un errore.
            return CalendarioLavorativo.PREDEFINITO;
        }
    }
}
