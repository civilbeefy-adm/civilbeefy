package it.civilbeefy.api.utenti;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.GestioneRuoliService;
import it.civilbeefy.api.accesso.ModelliRuolo;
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
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoloDisponibile;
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
 *
 * <p>Voce 2.7 (ADR 0035): i ruoli degli utenti si leggono e si scrivono nel DATABASE ({@code user_roles},
 * tramite {@link GestioneRuoliService}: nessuna escalation, ultimo titolare, audit {@code tenant_admin}, cache
 * espulsa dopo il commit). Il provider riceve solo un ruolo base ({@code admin}, {@code operator} o
 * {@code viewer}, vedi {@link #ruoloBase}) finché la sorgente dei permessi è {@code ibrido}: il token continua a
 * funzionare, ma concede solo ciò che concedono i ruoli base. I compositi del provider già assegnati non si toccano.
 */
@Service
public class UtentiAziendaService {

    private static final String ADMIN = ModelliRuolo.CODICE_SISTEMA;
    private static final Map<UUID, ReentrantLock> LOCKS = new ConcurrentHashMap<>();

    private final AmministrazioneIdentita identity;
    private final AbilitazioniService entitlements;
    private final TenantRepository tenants;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final GestioneRuoliService ruoli;

    public UtentiAziendaService(AmministrazioneIdentita identity, AbilitazioniService entitlements,
                                TenantRepository tenants, JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
                                GestioneRuoliService ruoli) {
        this.identity = identity;
        this.entitlements = entitlements;
        this.tenants = tenants;
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.ruoli = ruoli;
    }

    /** Utenti dell'azienda con i ruoli del database (codici dei ruoli dell'azienda). */
    public List<UtenteTenant> list() {
        List<UtenteTenant> utenti = identity.listUsers(ContestoTenant.require(), slug());
        Map<String, List<String>> perUtente = ruoli.ruoliPerUtente();
        return utenti.stream().map(u -> conRuoli(u, perUtente.getOrDefault(u.id(), List.of()))).toList();
    }

    /** Ruoli dell'azienda dal database: di sistema, standard e personalizzati, con l'etichetta. */
    public List<RuoloDisponibile> roles() {
        return ruoli.elenca().stream().map(r -> new RuoloDisponibile(r.code(), r.label(), r.kind())).toList();
    }

    /**
     * Il ruolo base da dare al provider per un utente con questi ruoli: il più alto tra {@code admin},
     * {@code operator} e {@code viewer} che l'utente ha; senza nessuno dei tre, {@code viewer} (il minimo: il
     * provider vuole sempre un ruolo base valido). Serve finché il token è la sorgente dei permessi (2.9).
     */
    static String ruoloBase(Set<String> codici) {
        for (Ruolo r : Ruolo.values()) {
            if (codici.contains(r.code())) {
                return r.code();
            }
        }
        return Ruolo.VIEWER.code();
    }

    private static UtenteTenant conRuoli(UtenteTenant u, List<String> codici) {
        return new UtenteTenant(u.id(), u.username(), u.email(), u.firstName(), u.lastName(), u.enabled(), codici,
                u.createdAt());
    }

    private static Set<String> validaRuoli(List<String> roles) {
        if (roles == null || roles.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Serve almeno un ruolo");
        }
        Set<String> codici = new LinkedHashSet<>(roles);
        if (codici.size() != roles.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ruoli ripetuti");
        }
        return codici;
    }

    /**
     * Crea l'utente senza password e gli manda il link per sceglierla. I ruoli si verificano PRIMA di creare
     * l'utente (esistono, nessuna escalation), poi si scrivono nel database; al provider va un solo ruolo base.
     */
    public EsitoInvito invite(InvitoInput input, GestioneRuoliService.Attore attore, String actorName) {
        UUID tenantId = ContestoTenant.require();
        String slug = slug();
        Set<String> codici = validaRuoli(input.roles());
        ruoli.verificaAssegnabili(codici, attore);
        int maxUsers = entitlements.current().maxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti del piano (" + maxUsers + "): chiedi un piano più ampio");
        }
        UtenteTenant created = identity.createUser(tenantId, slug, new NuovoUtenteTenant(input.username().trim(),
                input.email().trim(), input.firstName().trim(), input.lastName().trim(),
                List.of(ruoloBase(codici))), null);
        try {
            ruoli.impostaRuoli(created.id(), codici, attore);
        } catch (RuntimeException e) {
            // Un ruolo tolto o un permesso perso tra la verifica e la scrittura: l'utente non resta attivo senza ruoli.
            try {
                identity.updateUser(tenantId, slug, created.id(), false, null);
            } catch (RuntimeException compensation) {
                e.addSuppressed(compensation);
            }
            throw e;
        }
        UtenteTenant user = conRuoli(created, new ArrayList<>(codici));
        record(tenantId, attore.id(), actorName, "user.invite", Map.of("userId", user.id(), "username", user.username(),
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
     * Attiva o disattiva e/o sostituisce i ruoli. Idempotente: ripetere lo stesso stato non ha effetti.
     * Disattivare chiude le sessioni aperte dell'utente (i token già emessi scadono da soli).
     */
    public UtenteTenant update(String userId, AggiornamentoInput update, GestioneRuoliService.Attore attore,
                               String actorName) {
        UUID tenantId = ContestoTenant.require();
        // Controllo «resta un amministratore» e modifica sono più chiamate (database e provider): si serializzano per
        // azienda, così due amministratori non si disattivano a vicenda nello stesso istante (per istanza).
        ReentrantLock lock = LOCKS.computeIfAbsent(tenantId, k -> new ReentrantLock());
        lock.lock();
        try {
            return applyUpdate(tenantId, userId, update, attore, actorName);
        } finally {
            lock.unlock();
        }
    }

    private UtenteTenant applyUpdate(UUID tenantId, String userId, AggiornamentoInput update,
                                     GestioneRuoliService.Attore attore, String actorName) {
        String slug = slug();
        Set<String> nuoviRuoli = update.roles() == null ? null : validaRuoli(update.roles());
        List<UtenteTenant> utenti = identity.listUsers(tenantId, slug);
        UtenteTenant current = utenti.stream().filter(u -> u.id().equals(userId)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato"));
        Set<String> titolari = ruoli.titolari();
        boolean willBeEnabled = update.enabled() == null ? current.enabled() : update.enabled();
        boolean staysAdmin = willBeEnabled && (nuoviRuoli == null ? titolari.contains(userId) : nuoviRuoli.contains(ADMIN));
        boolean isAdminNow = current.enabled() && titolari.contains(userId);
        if (isAdminNow && !staysAdmin) {
            if (userId.equals(attore.id())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Non puoi disattivarti né toglierti il ruolo di amministratore: chiedilo a un altro amministratore");
            }
            boolean anotherAdmin = utenti.stream()
                    .anyMatch(u -> !u.id().equals(userId) && u.enabled() && titolari.contains(u.id()));
            if (!anotherAdmin) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "L'azienda deve avere almeno un amministratore attivo");
            }
        }
        // Prima il database: se un ruolo non esiste, manca un permesso o l'ultimo titolare lo vieta, il provider non è toccato.
        if (nuoviRuoli != null) {
            ruoli.impostaRuoli(userId, nuoviRuoli, attore);
        }
        List<String> perProvider = null;
        if (nuoviRuoli != null) {
            String base = ruoloBase(nuoviRuoli);
            List<String> attualiBase = current.roles().stream().filter(r -> Ruolo.fromCode(r).isPresent()).toList();
            if (!attualiBase.equals(List.of(base))) {
                perProvider = new ArrayList<>(List.of(base));
                // I compositi del provider (ruoli personalizzati di prima della 2.6) restano com'erano.
                current.roles().stream().filter(r -> Ruolo.fromCode(r).isEmpty()).forEach(perProvider::add);
            }
        }
        UtenteTenant user = identity.updateUser(tenantId, slug, userId, update.enabled(), perProvider);
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        if (update.enabled() != null && update.enabled() != current.enabled()) {
            details.put("enabled", update.enabled());
            // I ruoli hanno già il loro registro (audit_ruoli e audit_utenti, una riga per ruolo): qui solo lo stato.
            record(tenantId, attore.id(), actorName, update.enabled() ? "user.enable" : "user.disable", details);
        }
        return conRuoli(user, ruoli.ruoliPerUtente().getOrDefault(userId, List.of()));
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
