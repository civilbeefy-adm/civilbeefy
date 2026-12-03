package it.civilbeefy.api.identita;

import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.CONFLICT;
import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.INVALID;
import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.NOT_FOUND;
import static it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind.UNAVAILABLE;

import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.accesso.Ruolo;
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
 * I ruoli personalizzati delle aziende sono ruoli del client {@code civil-beefy-ruoli} (ADR 0025),
 * compositi dei ruoli-permesso del realm: i permessi amministrativi fini (v2) limitano il service
 * account a quel solo client.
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

    private String rolesClientUuid;
    private String serviceUserId;
    private String accessToken;
    private Instant tokenExpiresAt = Instant.EPOCH;

    public KeycloakAmministrazioneIdentita(IdentitaProperties properties, RestClient.Builder builder, Clock clock) {
        this.config = properties;
        this.http = builder.build();
        this.clock = clock;
    }

    @Override
    public List<UtenteTenant> listUsers(UUID tenantId, String slug) {
        List<Map<String, Object>> users = call(() -> http.get()
                .uri(admin("/users?briefRepresentation=false&max=" + MAX_USERS + "&q=" + TENANT_ATTRIBUTE + ":" + tenantId))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        List<UtenteTenant> result = new ArrayList<>();
        for (Map<String, Object> user : users) {
            if (belongsTo(user, tenantId)) {
                result.add(toTenantUser(user, appRoles((String) user.get("id"), slug)));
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
    public UtenteTenant createUser(UUID tenantId, String slug, NuovoUtenteTenant user, String temporaryPassword) {
        // Prima di creare l'utente: ruoli validi e dell'azienda (niente utenti a metà per un nome sbagliato).
        resolveRoles(slug, user.roles());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("username", user.username());
        body.put("email", user.email());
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
        try {
            setAppRoles(slug, userId, user.roles());
        } catch (RuntimeException e) {
            // Niente utenti a metà: senza ruolo l'utente viene eliminato.
            call(() -> http.delete().uri(admin("/users/" + userId)).headers(h -> h.setBearerAuth(token()))
                    .retrieve().toBodilessEntity());
            throw e;
        }
        return toTenantUser(fetchUser(tenantId, userId), appRoles(userId, slug));
    }

    @Override
    public UtenteTenant updateUser(UUID tenantId, String slug, String userId, Boolean enabled, List<String> roles) {
        Map<String, Object> user = fetchUser(tenantId, userId);
        if (roles != null) {
            resolveRoles(slug, roles);
        }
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
        if (roles != null) {
            setAppRoles(slug, userId, roles);
        }
        return toTenantUser(fetchUser(tenantId, userId), appRoles(userId, slug));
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

    /** Ruoli dell'utente: quelli base ({@link Ruolo}) e i personalizzati dell'azienda, in ordine alfabetico. */
    private List<String> appRoles(String userId, String slug) {
        List<Map<String, Object>> roles = call(() -> http.get().uri(admin("/users/" + userId + "/role-mappings/realm"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        List<String> result = new ArrayList<>(roles == null ? List.<String>of() : roles.stream()
                .map(r -> (String) r.get("name"))
                .filter(name -> Ruolo.fromCode(name).isPresent())
                .sorted().toList());
        result.addAll(customRolesOf(userId).stream().map(r -> (String) r.get("name"))
                .filter(name -> AmministrazioneIdentita.isRuoloDi(slug, name)).sorted().toList());
        return result;
    }

    private List<Map<String, Object>> customRolesOf(String userId) {
        List<Map<String, Object>> mapped = call(() -> http.get()
                .uri(admin("/users/" + userId + "/role-mappings/clients/" + rolesClient()))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        return mapped == null ? List.of() : mapped;
    }

    /**
     * Rappresentazioni dei ruoli personalizzati indicati, dopo aver verificato che appartengano
     * all'azienda {@code slug} (il prefisso è l'unico confine tra aziende) e che esistano.
     */
    private List<Map<String, Object>> resolveRoles(String slug, List<String> roles) {
        requireSlug(slug);
        List<Map<String, Object>> custom = new ArrayList<>();
        for (String role : roles) {
            if (Ruolo.fromCode(role).isPresent()) {
                continue;
            }
            if (!AmministrazioneIdentita.isRuoloDi(slug, role)) {
                throw new AmministrazioneIdentitaException(INVALID, "Ruolo non valido per questa azienda: " + role);
            }
            custom.add(findRole(role).orElseThrow(
                    () -> new AmministrazioneIdentitaException(INVALID, "Ruolo personalizzato inesistente: " + role)));
        }
        return custom;
    }

    /** Lascia all'utente esattamente i ruoli indicati (base e personalizzati); i ruoli tecnici non si toccano. */
    private void setAppRoles(String slug, String userId, List<String> roles) {
        List<Map<String, Object>> custom = resolveRoles(slug, roles);
        List<String> base = roles.stream().filter(r -> Ruolo.fromCode(r).isPresent()).toList();
        setBaseRoles(userId, base);
        List<String> customNames = custom.stream().map(r -> (String) r.get("name")).toList();
        List<Map<String, Object>> current = customRolesOf(userId);
        List<Map<String, Object>> toRemove = current.stream().filter(r -> !customNames.contains(r.get("name"))).toList();
        if (!toRemove.isEmpty()) {
            call(() -> http.method(org.springframework.http.HttpMethod.DELETE)
                    .uri(admin("/users/" + userId + "/role-mappings/clients/" + rolesClient()))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toRemove)
                    .retrieve().toBodilessEntity());
        }
        List<Map<String, Object>> toAdd = custom.stream()
                .filter(r -> current.stream().noneMatch(c -> r.get("name").equals(c.get("name")))).toList();
        if (!toAdd.isEmpty()) {
            call(() -> http.post().uri(admin("/users/" + userId + "/role-mappings/clients/" + rolesClient()))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toAdd)
                    .retrieve().toBodilessEntity());
        }
    }

    /** Lascia all'utente esattamente i ruoli base indicati. */
    private void setBaseRoles(String userId, List<String> roles) {
        List<Map<String, Object>> mapped = call(() -> http.get().uri(admin("/users/" + userId + "/role-mappings/realm"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        List<Map<String, Object>> current = mapped == null ? List.of() : mapped;
        List<Map<String, Object>> toRemove = current.stream()
                .filter(r -> Ruolo.fromCode((String) r.get("name")).isPresent() && !roles.contains(r.get("name")))
                .toList();
        if (!toRemove.isEmpty()) {
            call(() -> http.method(org.springframework.http.HttpMethod.DELETE)
                    .uri(admin("/users/" + userId + "/role-mappings/realm"))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toRemove)
                    .retrieve().toBodilessEntity());
        }
        List<String> missing = roles.stream()
                .filter(role -> current.stream().noneMatch(r -> role.equals(r.get("name")))).toList();
        if (!missing.isEmpty()) {
            // I ruoli si leggono tra quelli assegnabili all'utente: il client non ha accesso ai ruoli del realm.
            List<Map<String, Object>> available = call(() -> http.get()
                    .uri(admin("/users/" + userId + "/role-mappings/realm/available"))
                    .headers(h -> h.setBearerAuth(token()))
                    .retrieve().body(LIST));
            List<Map<String, Object>> toAdd = available == null ? List.of() : available.stream()
                    .filter(r -> missing.contains(r.get("name"))).toList();
            if (toAdd.size() != missing.size()) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE, "Ruolo non trovato nel provider di identità");
            }
            call(() -> http.post().uri(admin("/users/" + userId + "/role-mappings/realm"))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toAdd)
                    .retrieve().toBodilessEntity());
        }
    }

    @Override
    public void eliminaAzienda(UUID tenantId, String slug) {
        requireSlug(slug);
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
        // Senza utenti nessun ruolo è più assegnato: la cancellazione non incontra conflitti.
        for (RuoloAziendale role : listRoles(slug)) {
            deleteRole(slug, role.name());
        }
    }

    // --- Ruoli personalizzati (ADR 0025) ----------------------------------------------------------

    @Override
    public List<RuoloAziendale> listRoles(String slug) {
        requireSlug(slug);
        List<Map<String, Object>> roles = call(() -> http.get()
                .uri(admin("/clients/" + rolesClient() + "/roles?max=" + MAX_USERS + "&search=" + slug + "."))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        List<RuoloAziendale> result = new ArrayList<>();
        for (Map<String, Object> role : roles == null ? List.<Map<String, Object>>of() : roles) {
            String name = (String) role.get("name");
            if (AmministrazioneIdentita.isRuoloDi(slug, name)) {
                result.add(new RuoloAziendale(name, permissionsOf((String) role.get("id"))));
            }
        }
        result.sort(Comparator.comparing(RuoloAziendale::name));
        return result;
    }

    @Override
    public RuoloAziendale saveRole(String slug, String name, Set<String> permissions) {
        requireOwnRole(slug, name);
        Map<String, Map<String, Object>> known = permissionRoles();
        for (String permission : permissions) {
            if (!known.containsKey(permission)) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE,
                        "Permesso " + permission + " non presente nel provider di identità: avvia keycloak-setup");
            }
        }
        Map<String, Object> existing = findRole(name).orElse(null);
        boolean created = existing == null;
        if (created) {
            call(() -> http.post().uri(admin("/clients/" + rolesClient() + "/roles"))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(Map.of("name", name))
                    .retrieve().toBodilessEntity());
            existing = findRole(name).orElseThrow(
                    () -> new AmministrazioneIdentitaException(UNAVAILABLE, "Ruolo non creato dal provider di identità"));
        }
        String id = (String) existing.get("id");
        List<Map<String, Object>> current = created ? List.of() : composites(id);
        List<Map<String, Object>> toRemove = current.stream().filter(r -> !permissions.contains(r.get("name"))).toList();
        List<Map<String, Object>> toAdd = permissions.stream()
                .filter(p -> current.stream().noneMatch(r -> p.equals(r.get("name"))))
                .sorted().map(known::get).toList();
        if (!toRemove.isEmpty()) {
            call(() -> http.method(org.springframework.http.HttpMethod.DELETE)
                    .uri(admin("/roles-by-id/" + id + "/composites"))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toRemove)
                    .retrieve().toBodilessEntity());
        }
        if (!toAdd.isEmpty()) {
            call(() -> http.post().uri(admin("/roles-by-id/" + id + "/composites"))
                    .headers(h -> h.setBearerAuth(token()))
                    .contentType(MediaType.APPLICATION_JSON).body(toAdd)
                    .retrieve().toBodilessEntity());
        }
        if (!created && (!toRemove.isEmpty() || !toAdd.isEmpty())) {
            // I permessi stanno nel token: chi ha il ruolo deve rinnovarlo subito.
            logoutUsersWithRole(name);
        }
        return new RuoloAziendale(name, permissions.stream().sorted().toList());
    }

    @Override
    public boolean deleteRole(String slug, String name) {
        requireOwnRole(slug, name);
        if (findRole(name).isEmpty()) {
            return false;
        }
        // Keycloak cancella anche i ruoli assegnati: il blocco è qui.
        if (!usersWithRole(name, 1).isEmpty()) {
            throw new AmministrazioneIdentitaException(CONFLICT,
                    "Il ruolo è ancora assegnato a uno o più utenti: toglilo prima dagli utenti");
        }
        call(() -> http.delete().uri(admin("/clients/" + rolesClient() + "/roles/" + name))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().toBodilessEntity());
        return true;
    }

    private static void requireSlug(String slug) {
        if (slug == null || !slug.matches("[a-z0-9][a-z0-9-]*")) {
            throw new AmministrazioneIdentitaException(INVALID, "Sigla dell'azienda non valida");
        }
    }

    /** Il nome deve essere {@code <slug>.<nome breve>}: un altro prefisso è un'altra azienda. */
    private static void requireOwnRole(String slug, String name) {
        requireSlug(slug);
        if (!AmministrazioneIdentita.isRuoloDi(slug, name)) {
            throw new AmministrazioneIdentitaException(INVALID, "Nome del ruolo non valido per questa azienda");
        }
    }

    private Optional<Map<String, Object>> findRole(String name) {
        try {
            return Optional.ofNullable(call(() -> http.get()
                    .uri(admin("/clients/" + rolesClient() + "/roles/" + name))
                    .headers(h -> h.setBearerAuth(token()))
                    .retrieve().body(MAP)));
        } catch (AmministrazioneIdentitaException e) {
            if (e.kind() == NOT_FOUND) {
                return Optional.empty();
            }
            throw e;
        }
    }

    private List<Map<String, Object>> composites(String roleId) {
        List<Map<String, Object>> composites = call(() -> http.get().uri(admin("/roles-by-id/" + roleId + "/composites"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        return composites == null ? List.of() : composites;
    }

    private List<String> permissionsOf(String roleId) {
        return composites(roleId).stream().map(r -> (String) r.get("name"))
                .filter(name -> Permesso.fromCode(name).isPresent()).sorted().toList();
    }

    private List<Map<String, Object>> usersWithRole(String name, int max) {
        List<Map<String, Object>> users = call(() -> http.get()
                .uri(admin("/clients/" + rolesClient() + "/roles/" + name + "/users?max=" + max))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        return users == null ? List.of() : users;
    }

    private void logoutUsersWithRole(String name) {
        for (Map<String, Object> user : usersWithRole(name, MAX_USERS)) {
            logout((String) user.get("id"));
        }
    }

    /**
     * Ruoli-permesso del realm (uno per {@link Permesso}) con id e nome. Il service account non può
     * leggere i ruoli del realm: li vede tra quelli assegnabili al proprio utente, a cui non sono mai assegnati.
     */
    private Map<String, Map<String, Object>> permissionRoles() {
        List<Map<String, Object>> available = call(() -> http.get()
                .uri(admin("/users/" + serviceUserId() + "/role-mappings/realm/available"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().body(LIST));
        Map<String, Map<String, Object>> result = new LinkedHashMap<>();
        for (Map<String, Object> role : available == null ? List.<Map<String, Object>>of() : available) {
            String name = (String) role.get("name");
            if (Permesso.fromCode(name).isPresent()) {
                result.put(name, role);
            }
        }
        return result;
    }

    private synchronized String serviceUserId() {
        if (serviceUserId == null) {
            List<Map<String, Object>> users = call(() -> http.get()
                    .uri(admin("/users?exact=true&username=service-account-" + config.clientId()))
                    .headers(h -> h.setBearerAuth(token()))
                    .retrieve().body(LIST));
            if (users == null || users.isEmpty()) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE, "Utente di servizio non trovato nel provider di identità");
            }
            serviceUserId = (String) users.get(0).get("id");
        }
        return serviceUserId;
    }

    /** Identificativo interno del client dei ruoli, cercato per {@code clientId} e poi ricordato. */
    private synchronized String rolesClient() {
        if (rolesClientUuid == null) {
            List<Map<String, Object>> clients = call(() -> http.get()
                    .uri(admin("/clients?clientId=" + config.rolesClientId()))
                    .headers(h -> h.setBearerAuth(token()))
                    .retrieve().body(LIST));
            rolesClientUuid = clients == null ? null : clients.stream()
                    .filter(c -> config.rolesClientId().equals(c.get("clientId")))
                    .map(c -> (String) c.get("id")).findFirst().orElse(null);
            if (rolesClientUuid == null) {
                throw new AmministrazioneIdentitaException(UNAVAILABLE,
                        "Client dei ruoli personalizzati non trovato nel provider di identità: avvia keycloak-setup");
            }
        }
        return rolesClientUuid;
    }

    private void logout(String userId) {
        call(() -> http.post().uri(admin("/users/" + userId + "/logout"))
                .headers(h -> h.setBearerAuth(token()))
                .retrieve().toBodilessEntity());
    }

    private static UtenteTenant toTenantUser(Map<String, Object> user, List<String> roles) {
        Object created = user.get("createdTimestamp");
        return new UtenteTenant((String) user.get("id"), (String) user.get("username"), (String) user.get("email"),
                (String) user.get("firstName"), (String) user.get("lastName"),
                Boolean.TRUE.equals(user.get("enabled")), roles,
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
                throw new AmministrazioneIdentitaException(CONFLICT, "Nome utente o email già in uso", e);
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
