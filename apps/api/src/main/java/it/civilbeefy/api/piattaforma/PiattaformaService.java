package it.civilbeefy.api.piattaforma;

import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.licenze.Licenza;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoTenant;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoUtente;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AuditDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoTenantInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoUtenteInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.TenantDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.UtenteConPassword;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.RuoloAziendale;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.tenant.AccessoTenantService;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.StatoTenant;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.tenant.TipoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Operazioni della console di piattaforma: aziende, licenze, utenti e registro.
 *
 * <p>Tutti gli accessi al database avvengono con {@code app.worker = 'platform-admin'}
 * ({@link ContestoWorker}): le policy RLS dedicate (V5) mostrano SOLO aziende, licenze e registro
 * di tutte le aziende; i dati di dominio restano invisibili. Ogni modifica viene registrata in
 * {@code platform_audit} con l'amministratore che l'ha fatta (mai password o segreti).
 */
@Service
public class PiattaformaService {

    static final String WORKER = "platform-admin";

    private final TenantRepository tenants;
    private final LicenzaRepository licenses;
    private final AmministrazioneIdentita identity;
    private final AccessoTenantService tenantAccess;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final Clock clock;

    public PiattaformaService(TenantRepository tenants, LicenzaRepository licenses, AmministrazioneIdentita identity,
                           AccessoTenantService tenantAccess, JdbcTemplate jdbc, TransactionTemplate tx,
                           ObjectMapper json, Clock clock) {
        this.tenants = tenants;
        this.licenses = licenses;
        this.identity = identity;
        this.tenantAccess = tenantAccess;
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.clock = clock;
    }

    // --- Aziende e licenze ------------------------------------------------------------------------

    public List<TenantDto> listTenants() {
        return asPlatform(() -> {
            Map<UUID, Licenza> latest = licenses.findAll().stream()
                    .collect(Collectors.toMap(Licenza::getTenantId, Function.identity(),
                            (a, b) -> a.getValidFrom().isAfter(b.getValidFrom()) ? a : b));
            return tenants.findAll().stream()
                    .sorted(Comparator.comparing(Tenant::getName, String.CASE_INSENSITIVE_ORDER))
                    .map(t -> toDto(t, latest.get(t.getId())))
                    .toList();
        });
    }

    public TenantDto getTenant(UUID id) {
        return asPlatform(() -> toDto(requireTenant(id), currentLicense(id)));
    }

    public TenantDto createTenant(NuovoTenantInput input, AmministratorePiattaforma admin) {
        validateFeatures(input.license().features());
        return asPlatform(() -> {
            if (tenants.existsById(input.id())) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Esiste già un'azienda con questo identificativo");
            }
            if (tenants.findAll().stream().anyMatch(t -> t.getSlug().equals(input.slug()))) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Sigla già usata da un'altra azienda");
            }
            Tenant tenant = tenants.save(new Tenant(input.id(), input.name().trim(), input.slug(), TipoTenant.CUSTOMER));
            LicenzaInput l = input.license();
            Instant now = clock.instant();
            validateValidity(now, l.validUntil());
            Licenza license = licenses.save(new Licenza(UUID.randomUUID(), tenant.getId(), l.plan().trim(), l.maxUsers(),
                    l.features(), l.aiQuotaMonthly(), now, l.validUntil()));
            tenants.flush();
            licenses.flush();
            audit(tenant.getId(), admin, "tenant.create", Map.of("name", tenant.getName(), "slug", tenant.getSlug(),
                    "license", licenseDetails(license)));
            return toDto(tenant, license);
        });
    }

    public TenantDto updateTenant(UUID id, AggiornamentoTenant update, AmministratorePiattaforma admin) {
        TenantDto result = asPlatform(() -> {
            Tenant tenant = requireTenant(id);
            Map<String, Object> details = new LinkedHashMap<>();
            if (!tenant.getName().equals(update.name().trim())) {
                details.put("name", Map.of("from", tenant.getName(), "to", update.name().trim()));
                tenant.rename(update.name().trim());
            }
            StatoTenant status = "suspended".equals(update.status()) ? StatoTenant.SUSPENDED : StatoTenant.ACTIVE;
            String action = "tenant.update";
            if (tenant.getStatus() != status) {
                details.put("status", Map.of("from", code(tenant.getStatus()), "to", code(status)));
                action = status == StatoTenant.SUSPENDED ? "tenant.suspend" : "tenant.activate";
                tenant.setStatus(status);
            }
            tenants.saveAndFlush(tenant);
            if (!details.isEmpty()) {
                audit(id, admin, action, details);
            }
            return toDto(tenant, currentLicense(id));
        });
        tenantAccess.evict(id);
        return result;
    }

    public TenantDto updateLicense(UUID id, LicenzaInput input, AmministratorePiattaforma admin) {
        validateFeatures(input.features());
        return asPlatform(() -> {
            Tenant tenant = requireTenant(id);
            Licenza license = currentLicense(id);
            Instant now = clock.instant();
            if (license == null) {
                validateValidity(now, input.validUntil());
                license = new Licenza(UUID.randomUUID(), id, input.plan().trim(), input.maxUsers(), input.features(),
                        input.aiQuotaMonthly(), now, input.validUntil());
            } else {
                if (license.getSignature() != null) {
                    throw new PiattaformaException(HttpStatus.CONFLICT, "Licenza offline firmata: si sostituisce con una nuova licenza, non si modifica");
                }
                validateValidity(license.getValidFrom(), input.validUntil());
                license.update(input.plan().trim(), input.maxUsers(), input.features(), input.aiQuotaMonthly(),
                        input.validUntil());
            }
            licenses.saveAndFlush(license);
            audit(id, admin, "license.update", licenseDetails(license));
            return toDto(tenant, license);
        });
    }

    // --- Utenti -----------------------------------------------------------------------------------

    public List<UtenteTenant> listUsers(UUID tenantId) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        return identity.listUsers(tenantId, tenant.getSlug());
    }

    public UtenteConPassword createUser(UUID tenantId, NuovoUtenteInput input, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        AmministrazioneIdentita.validaRuoli(input.roles(), tenant.getSlug());
        Licenza license = asPlatform(() -> currentLicense(tenantId));
        int maxUsers = license == null ? 0 : license.getMaxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new PiattaformaException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti della licenza (" + maxUsers + "): aumentalo o disattiva un utente");
        }
        String password = PasswordTemporanee.generate();
        UtenteTenant user = identity.createUser(tenantId, tenant.getSlug(), new NuovoUtenteTenant(input.username().trim(),
                input.email().trim(), input.firstName().trim(), input.lastName().trim(), input.roles()), password);
        asPlatform(() -> {
            audit(tenantId, admin, "user.create", Map.of("userId", user.id(), "username", user.username(),
                    "roles", input.roles()));
            return null;
        });
        return new UtenteConPassword(user, password);
    }

    public UtenteTenant updateUser(UUID tenantId, String userId, AggiornamentoUtente update, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        if (update.roles() != null) {
            AmministrazioneIdentita.validaRuoli(update.roles(), tenant.getSlug());
        }
        UtenteTenant user = identity.updateUser(tenantId, tenant.getSlug(), userId, update.enabled(), update.roles());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        if (update.enabled() != null) {
            details.put("enabled", update.enabled());
        }
        if (update.roles() != null) {
            details.put("roles", update.roles());
        }
        String action = update.enabled() == null ? "user.role" : update.enabled() ? "user.enable" : "user.disable";
        asPlatform(() -> {
            audit(tenantId, admin, action, details);
            return null;
        });
        return user;
    }

    public String resetPassword(UUID tenantId, String userId, AmministratorePiattaforma admin) {
        asPlatform(() -> requireTenant(tenantId));
        String password = PasswordTemporanee.generate();
        identity.resetPassword(tenantId, userId, password);
        asPlatform(() -> {
            audit(tenantId, admin, "user.password-reset", Map.of("userId", userId));
            return null;
        });
        return password;
    }

    // --- Ruoli personalizzati (ADR 0025) ---------------------------------------------------------------

    public List<RuoloDto> listRoles(UUID tenantId) {
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        return identity.listRoles(slug).stream().map(r -> toDto(slug, r)).toList();
    }

    public RuoloDto saveRole(UUID tenantId, String name, RuoloInput input, AmministratorePiattaforma admin) {
        requireShortName(name);
        for (String permission : input.permissions()) {
            if (Permesso.fromCode(permission).isEmpty()) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Permesso sconosciuto: " + permission);
            }
        }
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        RuoloAziendale role = identity.saveRole(slug, AmministrazioneIdentita.nomeRuolo(slug, name), input.permissions());
        asPlatform(() -> {
            audit(tenantId, admin, "role.save", Map.of("name", name, "permissions", role.permissions()));
            return null;
        });
        return toDto(slug, role);
    }

    public void deleteRole(UUID tenantId, String name, AmministratorePiattaforma admin) {
        requireShortName(name);
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        if (identity.deleteRole(slug, AmministrazioneIdentita.nomeRuolo(slug, name))) {
            asPlatform(() -> {
                audit(tenantId, admin, "role.delete", Map.of("name", name));
                return null;
            });
        }
    }

    private static RuoloDto toDto(String slug, RuoloAziendale role) {
        return new RuoloDto(role.name().substring(slug.length() + 1), role.permissions());
    }

    private static void requireShortName(String name) {
        if (!AmministrazioneIdentita.NOME_BREVE.matcher(name).matches()) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST,
                    "Nome del ruolo non valido: 2-40 caratteri tra minuscole, cifre e trattini");
        }
    }

    // --- Registro ---------------------------------------------------------------------------------

    public List<AuditDto> audit(UUID tenantId) {
        return asPlatform(() -> {
            requireTenant(tenantId);
            return jdbc.query("""
                    SELECT id, actor_name, action, details::text AS details, created_at
                    FROM platform_audit WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200
                    """, (rs, i) -> new AuditDto(rs.getObject("id", UUID.class), rs.getString("actor_name"),
                    rs.getString("action"), parse(rs.getString("details")),
                    rs.getTimestamp("created_at").toInstant()), tenantId);
        });
    }

    // --- Dettagli ---------------------------------------------------------------------------------

    private <T> T asPlatform(java.util.function.Supplier<T> work) {
        return ContestoWorker.callAs(WORKER, () -> tx.execute(status -> work.get()));
    }

    private Tenant requireTenant(UUID id) {
        return tenants.findById(id).orElseThrow(PiattaformaException::tenantNotFound);
    }

    private Licenza currentLicense(UUID tenantId) {
        return licenses.findByTenantIdOrderByValidFromDesc(tenantId).stream().findFirst().orElse(null);
    }

    private void audit(UUID tenantId, AmministratorePiattaforma admin, String action, Map<String, Object> details) {
        try {
            jdbc.update("""
                    INSERT INTO platform_audit (id, tenant_id, actor_id, actor_name, action, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, admin.id(), admin.name(), action, json.writeValueAsString(details));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private Map<String, Object> parse(String details) {
        try {
            return json.readValue(details, new TypeReference<>() {
            });
        } catch (JsonProcessingException e) {
            return Map.of();
        }
    }

    private static void validateFeatures(Set<String> features) {
        for (String feature : features) {
            if (!Funzionalita.ALL.contains(feature)) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Funzionalità sconosciuta: " + feature);
            }
        }
    }

    private static void validateValidity(Instant validFrom, Instant validUntil) {
        if (validUntil != null && !validUntil.isAfter(validFrom)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "La scadenza deve essere successiva all'inizio della licenza");
        }
    }

    private static Map<String, Object> licenseDetails(Licenza l) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("plan", l.getPlan());
        details.put("maxUsers", l.getMaxUsers());
        details.put("features", l.getFeatures().stream().sorted().toList());
        details.put("aiQuotaMonthly", l.getAiQuotaMonthly());
        details.put("validUntil", l.getValidUntil() == null ? null : l.getValidUntil().toString());
        return details;
    }

    private static String code(StatoTenant status) {
        return status.name().toLowerCase();
    }

    private static TenantDto toDto(Tenant t, Licenza l) {
        LicenzaDto license = l == null ? null : new LicenzaDto(l.getPlan(), l.getMaxUsers(),
                l.getFeatures(), l.getAiQuotaMonthly(), l.getValidFrom(), l.getValidUntil());
        return new TenantDto(t.getId(), t.getName(), t.getSlug(), t.getKind().name().toLowerCase(),
                code(t.getStatus()), t.getCreatedAt(), license);
    }
}
