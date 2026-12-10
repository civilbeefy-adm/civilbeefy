package it.civilbeefy.api.identita;

import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.CONFLICT;
import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.NOT_FOUND;
import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.UNAVAILABLE;

import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * {@link AmministrazioneIdentita} con le Admin REST API di Keycloak.
 *
 * <p>Usa il client riservato {@code civil-beefy-platform-admin} (service account con
 * {@code view-users}, {@code query-users} e {@code manage-users} SOLO sul realm delle aziende, scope
 * {@code kc-admin-api} richiesto da Keycloak 26.8.2+) e il flusso client credentials: nessuna
 * credenziale di amministratore di Keycloak nell'applicazione. Il segreto arriva dal {@code .env}.
 * Il provider gestisce solo l'identità (utenti, password, attributo {@code tenant_id}): ruoli e permessi
 * stanno nel database (ADR 0035).
 * L'appartenenza all'azienda è l'attributo utente {@code tenant_id}, lo stesso che finisce nel token.
 */
@Component
public class KeycloakAmministrazioneIdentita implements AmministrazioneIdentita {

    private static final String TENANT_ATTRIBUTE = "tenant_id";
    private static final int MAX_USERS = 1000;
    /** Validità del link d'invito: 72 ore. */
    private static final int INVITO_VALIDITA_SECONDI = 72 * 3600;
    private static final ParameterizedTypeReference<List<Map<String, Object>>> LIST = new ParameterizedTypeReference<>() {
    };
    private static final ParameterizedTypeReference<Map<String, Object>> MAP = new ParameterizedTypeReference<>() {
    };

    private final IdentitaProperties config;
    private final RestClient http;
    private final Clock clock;

    private String accessToken;
    private Instant tokenExpiresAt = Instant.EPOCH;

    public KeycloakAmministrazioneIdentita(IdentitaProperties properties, RestClient.Builder builder, Clock clock) {
        this.config = properties;
        this.http = builder.build();
        this.clock = clock;
    }

    @Override
    public List<UtenteTenant> listUsers(UUID tenantId) {
        List<Map<String, Object>> users = call(() -> http.get()
                .uri(admin("/users?briefRepresentation=false&max=" + MAX_USERS + "&q=" + TENANT_ATTRIBUTE + ":" + tenantId))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        List<UtenteTenant> result = new ArrayList<>();
        for (Map<String, Object> user : users) {
            if (belongsTo(user, tenantId)) {
                result.add(toTenantUser(user));
            }
        }
        result.sort(Comparator.comparing(UtenteTenant::username));
        return result;
    }

    @Override
    public int countUsers(UUID tenantId) {
        Integer count = call(() -> http.get()
                .uri(admin("/users/count?q=" + TENANT_ATTRIBUTE + ":" + tenantId))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(Integer.class));
        return count == null ? 0 : count;
    }

    @Override
    public UtenteTenant createUser(UUID tenantId, NuovoUtenteTenant user, String temporaryPassword) {
        Map<String, Object> body = new LinkedHashMap<>();
        // Il realm usa l'email come nome di accesso (ADR 0045): lo stesso nome e cognome può esistere in più aziende.
        String email = user.email().trim().toLowerCase(Locale.ROOT);
        body.put("username", email);
        body.put("email", email);
        body.put("firstName", user.firstName());
        body.put("lastName", user.lastName());
        body.put("enabled", true);
        body.put("emailVerified", false);
        body.put("attributes", Map.of(TENANT_ATTRIBUTE, List.of(tenantId.toString())));
        if (temporaryPassword != null) {
            body.put("credentials", List.of(Map.of("type", "password", "value", temporaryPassword, "temporary", true)));
        }

        URI location = call(() -> http.post().uri(admin("/users"))
                .headers(h -> h.setBearerAuth(token()))
                .contentType(MediaType.APPLICATION_JSON).body(body)
                .retrieve().toBodilessEntity().getHeaders().getLocation());
        if (location == null) {
            throw new AmministrazioneIdentitaException(UNAVAILABLE, "Il provider di identità non ha restituito l'utente creato");
        }
        String path = location.getPath();
        String userId = path.substring(path.lastIndexOf('/') + 1);
        return toTenantUser(fetchUser(tenantId, userId));
    }

    @Override
    public UtenteTenant updateUser(UUID tenantId, String userId, Boolean enabled) {
        Map<String, Object> user = fetchUser(tenantId, userId);
        if (enabled != null && !enabled.equals(user.get("enabled"))) {
            user.put("enabled", enabled);
            call(() -> http.put().uri(admin("/users/" + userId))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(user)
                    .retrieve().toBodilessEntity());
            if (!enabled) {
                logout(userId);
            }
        }
        return toTenantUser(fetchUser(tenantId, userId));
    }

    @Override
    public void resetPassword(UUID tenantId, String userId, String temporaryPassword) {
        fetchUser(tenantId, userId);
        call(() -> http.put().uri(admin("/users/" + userId + "/reset-password"))
                .headers(h -> h.setBearerAuth(token()))
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("type", "password", "value", temporaryPassword, "temporary", true))
                .retrieve().toBodilessEntity());
        logout(userId);
    }

    @Override
    public void inviaInvito(UUID tenantId, String userId) {
        fetchUser(tenantId, userId);
        try {
            call(() -> http.put().uri(admin("/users/" + userId + "/execute-actions-email?lifespan=" + INVITO_VALIDITA_SECONDI))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(List.of("UPDATE_PASSWORD"))
                    .retrieve().toBodilessEntity());
        } catch (AmministrazioneIdentitaException e) {
            if (e.kind() == UNAVAILABLE) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE,
                        "Invito non inviato: controlla l'email dell'utente e il server di posta del provider di identità", e);
            }
            throw e;
        }
    }

    // --- Dettagli -------------------------------------------------------------------------------

    /** L'utente, solo se appartiene all'azienda; altrimenti "non trovato" (senza rivelare altro). */
    private Map<String, Object> fetchUser(UUID tenantId, String userId) {
        if (userId == null || !userId.matches("[0-9a-fA-F-]{36}")) {
            throw new AmministrazioneIdentitaException(NOT_FOUND, "Utente non trovato");
        }
        Map<String, Object> user = call(() -> http.get().uri(admin("/users/" + userId))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(MAP));
        if (user == null || !belongsTo(user, tenantId)) {
            throw new AmministrazioneIdentitaException(NOT_FOUND, "Utente non trovato");
        }
        return new LinkedHashMap<>(user);
    }

    @SuppressWarnings("unchecked")
    private static boolean belongsTo(Map<String, Object> user, UUID tenantId) {
        Object attributes = user.get("attributes");
        if (!(attributes instanceof Map<?, ?> map)) {
            return false;
        }
        Object values = map.get(TENANT_ATTRIBUTE);
        return values instanceof List<?> list && list.size() == 1 && tenantId.toString().equals(list.get(0));
    }

    @Override
    public void eliminaAzienda(UUID tenantId) {
        for (Map<String, Object> user : call(() -> http.get()
                .uri(admin("/users?briefRepresentation=false&max=" + MAX_USERS + "&q=" + TENANT_ATTRIBUTE + ":" + tenantId))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST))) {
            if (belongsTo(user, tenantId)) {
                call(() -> http.delete().uri(admin("/users/" + user.get("id")))
                        .headers(h -> h.setBearerAuth(token()))
                        .retrieve().toBodilessEntity());
            }
        }
    }

    private void logout(String userId) {
        call(() -> http.post().uri(admin("/users/" + userId + "/logout"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().toBodilessEntity());
    }

    private static UtenteTenant toTenantUser(Map<String, Object> user) {
        Object created = user.get("createdTimestamp");
        return new UtenteTenant((String) user.get("id"), (String) user.get("username"), (String) user.get("email"),
                (String) user.get("firstName"), (String) user.get("lastName"),
                Boolean.TRUE.equals(user.get("enabled")), List.of(),
                created instanceof Number n ? Instant.ofEpochMilli(n.longValue()) : null);
    }

    private String admin(String path) {
        return base() + "/admin/realms/" + config.realm() + path;
    }

    private String base() {
        if (config.baseUrl() == null || config.baseUrl().isBlank()
                || config.clientSecret() == null || config.clientSecret().isBlank()) {
            throw new AmministrazioneIdentitaException(UNAVAILABLE,
                    "Gestione utenti non configurata (PLATFORM_KEYCLOAK_URL, PLATFORM_KEYCLOAK_CLIENT_SECRET)");
        }
        return config.baseUrl().replaceAll("/+$", "");
    }

    /** Token del service account, riusato fino a 30 secondi prima della scadenza. */
    private synchronized String token() {
        Instant now = clock.instant();
        if (accessToken == null || now.isAfter(tokenExpiresAt)) {
            LinkedMultiValueMap<String, String> form = new LinkedMultiValueMap<>();
            form.add("grant_type", "client_credentials");
            form.add("client_id", config.clientId());
            form.add("client_secret", config.clientSecret());
            Map<String, Object> response;
            try {
                response = http.post().uri(base() + "/realms/" + config.realm() + "/protocol/openid-connect/token")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form)
                        .retrieve().body(MAP);
            } catch (RestClientException e) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE, "Accesso del servizio al provider di identità non riuscito", e);
            }
            if (response == null || !(response.get("access_token") instanceof String value)) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE, "Risposta del provider di identità non valida");
            }
            long expiresIn = response.get("expires_in") instanceof Number n ? n.longValue() : 60;
            accessToken = value;
            tokenExpiresAt = now.plusSeconds(Math.max(0, expiresIn - 30));
        }
        return accessToken;
    }

    private <T> T call(java.util.function.Supplier<T> request) {
        try {
            return request.get();
        } catch (HttpClientErrorException e) {
            if (e.getStatusCode() == HttpStatus.NOT_FOUND) {
                throw new AmministrazioneIdentitaException(NOT_FOUND, "Utente non trovato", e);
            }
            if (e.getStatusCode() == HttpStatus.CONFLICT) {
                throw new AmministrazioneIdentitaException(CONFLICT, "Email già in uso", e);
            }
            if (e.getStatusCode() == HttpStatus.UNAUTHORIZED) {
                accessToken = null;
            }
            throw new AmministrazioneIdentitaException(UNAVAILABLE, "Il provider di identità ha rifiutato la richiesta (" + e.getStatusCode().value() + ")", e);
        } catch (AmministrazioneIdentitaException e) {
            throw e;
        } catch (RestClientException e) {
            throw new AmministrazioneIdentitaException(UNAVAILABLE, "Provider di identità non raggiungibile", e);
        }
    }
}
