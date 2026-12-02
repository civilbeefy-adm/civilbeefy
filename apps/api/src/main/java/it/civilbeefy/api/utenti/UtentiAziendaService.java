package it.civilbeefy.api.utenti;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.AggiornamentoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.EsitoInvito;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.InvitoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoliDisponibili;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoloBase;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoloPersonalizzato;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Gestione degli utenti da parte dell'amministratore dell'azienda (voce 5.4, ADR 0027).
 *
 * <p>L'azienda è sempre quella del token ({@link ContestoTenant}): nessun metodo riceve un id di
 * azienda dal chiamante. Il confine verso le altre aziende lo impone {@link AmministrazioneIdentita}
 * (appartenenza dell'utente e prefisso {@code <sigla>.} dei ruoli); qui si aggiungono il limite di
 * utenti del piano, le protezioni contro il blocco dell'azienda e il registro delle operazioni.
 */
@Service
public class UtentiAziendaService {

    private static final String ADMIN = Ruolo.ADMIN.code();
    private static final Map<UUID, ReentrantLock> LOCKS = new ConcurrentHashMap<>();

    private final AmministrazioneIdentita identity;
    private final AbilitazioniService entitlements;
    private final TenantRepository tenants;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;

    public UtentiAziendaService(AmministrazioneIdentita identity, AbilitazioniService entitlements,
                                TenantRepository tenants, JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json) {
        this.identity = identity;
        this.entitlements = entitlements;
        this.tenants = tenants;
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
    }

    public List<UtenteTenant> list() {
        return identity.listUsers(ContestoTenant.require(), slug());
    }

    public RuoliDisponibili roles() {
        List<RuoloBase> base = java.util.Arrays.stream(Ruolo.values())
                .map(r -> new RuoloBase(r.code(), r.isDiAccount() ? "account" : "site")).toList();
        List<RuoloPersonalizzato> custom = identity.listRoles(slug()).stream()
                .map(r -> new RuoloPersonalizzato(r.name(), r.permissions())).toList();
        return new RuoliDisponibili(base, custom);
    }

    /** Crea l'utente senza password e gli manda il link per sceglierla. */
    public EsitoInvito invite(InvitoInput input, String actorId, String actorName) {
        UUID tenantId = ContestoTenant.require();
        String slug = slug();
        AmministrazioneIdentita.validaRuoli(input.roles(), slug);
        int maxUsers = entitlements.current().maxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti del piano (" + maxUsers + "): chiedi un piano più ampio");
        }
        UtenteTenant user = identity.createUser(tenantId, slug, new NuovoUtenteTenant(input.username().trim(),
                input.email().trim(), input.firstName().trim(), input.lastName().trim(), input.roles()), null);
        record(tenantId, actorId, actorName, "user.invite", Map.of("userId", user.id(), "username", user.username(),
                "roles", input.roles()));
        // L'utente esiste già: se la posta non parte non è un errore dell'operazione, ma un invito da reinviare.
        try {
            identity.inviaInvito(tenantId, user.id());
            return new EsitoInvito(user, true, null);
        } catch (AmministrazioneIdentitaException e) {
            if (e.kind() != AmministrazioneIdentitaException.Kind.UNAVAILABLE) {
                throw e;
            }
            return new EsitoInvito(user, false, e.getMessage());
        }
    }

    /** Reinvia il link per scegliere la password. */
    public void reinvite(String userId, String actorId, String actorName) {
        UUID tenantId = ContestoTenant.require();
        UtenteTenant user = identity.listUsers(tenantId, slug()).stream()
                .filter(u -> u.id().equals(userId)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato"));
        if (!user.enabled()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "L'utente è disattivato: riattivalo prima di reinviare l'invito");
        }
        identity.inviaInvito(tenantId, userId);
        record(tenantId, actorId, actorName, "user.reinvite", Map.of("userId", userId));
    }

    /**
     * Attiva o disattiva e/o cambia i ruoli. Idempotente: ripetere lo stesso stato non ha effetti.
     * Disattivare chiude le sessioni aperte dell'utente (i token già emessi scadono da soli).
     */
    public UtenteTenant update(String userId, AggiornamentoInput update, String actorId, String actorName) {
        UUID tenantId = ContestoTenant.require();
        // Controllo «resta un amministratore» e modifica sono due chiamate al provider: si serializzano per
        // azienda, così due amministratori non si disattivano a vicenda nello stesso istante (per istanza).
        ReentrantLock lock = LOCKS.computeIfAbsent(tenantId, k -> new ReentrantLock());
        lock.lock();
        try {
            return applyUpdate(tenantId, userId, update, actorId, actorName);
        } finally {
            lock.unlock();
        }
    }

    private UtenteTenant applyUpdate(UUID tenantId, String userId, AggiornamentoInput update, String actorId, String actorName) {
        String slug = slug();
        if (update.roles() != null) {
            AmministrazioneIdentita.validaRuoli(update.roles(), slug);
        }
        UtenteTenant current = identity.listUsers(tenantId, slug).stream()
                .filter(u -> u.id().equals(userId)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato"));
        boolean willBeEnabled = update.enabled() == null ? current.enabled() : update.enabled();
        List<String> willHaveRoles = update.roles() == null ? current.roles() : update.roles();
        boolean staysAdmin = willBeEnabled && willHaveRoles.contains(ADMIN);
        boolean isAdminNow = current.enabled() && current.roles().contains(ADMIN);
        if (isAdminNow && !staysAdmin) {
            if (userId.equals(actorId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Non puoi disattivarti né toglierti il ruolo di amministratore: chiedilo a un altro amministratore");
            }
            boolean anotherAdmin = identity.listUsers(tenantId, slug).stream()
                    .anyMatch(u -> !u.id().equals(userId) && u.enabled() && u.roles().contains(ADMIN));
            if (!anotherAdmin) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "L'azienda deve avere almeno un amministratore attivo");
            }
        }
        UtenteTenant user = identity.updateUser(tenantId, slug, userId, update.enabled(), update.roles());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        if (update.enabled() != null && update.enabled() != current.enabled()) {
            details.put("enabled", update.enabled());
        }
        if (update.roles() != null && !java.util.Set.copyOf(update.roles()).equals(java.util.Set.copyOf(current.roles()))) {
            details.put("roles", update.roles());
        }
        if (details.size() > 2) {
            String action = details.containsKey("enabled") ? (update.enabled() ? "user.enable" : "user.disable") : "user.role";
            record(tenantId, actorId, actorName, action, details);
        }
        return user;
    }

    private String slug() {
        return tenants.findById(ContestoTenant.require())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Azienda non trovata")).getSlug();
    }

    private void record(UUID tenantId, String actorId, String actorName, String action, Map<String, Object> details) {
        try {
            String body = json.writeValueAsString(details);
            tx.executeWithoutResult(status -> jdbc.update("""
                    INSERT INTO audit_utenti (id, tenant_id, actor_id, actor_name, action, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, actorId, actorName, action, body));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
