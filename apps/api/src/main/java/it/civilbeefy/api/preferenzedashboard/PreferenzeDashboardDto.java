package it.civilbeefy.api.preferenzedashboard;

import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotNull;

/**
 * Preferenze della Dashboard. {@code layout}: {@code {"versione": n, "blocchi": [{"id", "visibile", "ordine",
 * "dimensione"}]}}, validato da {@link ValidatoreLayout}.
 */
public record PreferenzeDashboardDto(UUID id, Map<String, Object> layout, long version) {

    public record Input(@NotNull JsonNode layout) {
    }

    static PreferenzeDashboardDto from(PreferenzeDashboard p) {
        return new PreferenzeDashboardDto(p.getId(), p.getLayout(), p.getVersion());
    }
}
