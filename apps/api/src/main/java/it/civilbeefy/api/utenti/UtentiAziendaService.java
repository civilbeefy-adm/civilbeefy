package it.civilbeefy.api.utenti;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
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
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.maestranze.PersonaService;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.AggiornamentoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.EsitoInvito;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.InvitoInput;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.RuoloDisponibile;
import it.civilbeefy.api.utenti.UtentiAziendaDtos.UtenteElenco;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
 * (appartenenza dell'utente); qui si aggiungono il limite di
 * utenti del piano, le protezioni contro il blocco dell'azienda e il registro delle operazioni.
 *
 * <p>ADR 0035: i ruoli degli utenti si leggono e si scrivono nel DATABASE ({@code user_roles}, tramite
 * {@link GestioneRuoliService}: nessuna escalation, ultimo titolare, audit {@code tenant_admin}, cache espulsa
 * dopo il commit). Il provider di identità non ha ruoli.
 */
@Service
public class UtentiAziendaService {

    private static final String ADMIN = ModelliRuolo.CODICE_SISTEMA;
    private static final Map<UUID, ReentrantLock> LOCKS = new ConcurrentHashMap<>();

    private final AmministrazioneIdentita identity;
    private final AbilitazioniService entitlements;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final GestioneRuoliService ruoli;
    private final PersonaService persone;

    public UtentiAziendaService(AmministrazioneIdentita identity, AbilitazioniService entitlements,
                                JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
                                GestioneRuoliService ruoli, PersonaService persone) {
        this.persone = persone;
        this.identity = identity;
        this.entitlements = entitlements;
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.ruoli = ruoli;
    }

    /**
     * Utenti dell'azienda con i ruoli del database (codici dei ruoli dell'azienda) e la data dell'ultima email
     * d'invito partita, dal registro {@code audit_utenti} ({@code null} = mai mandata).
     */
    public List<UtenteElenco> list() {
        UUID tenantId = ContestoTenant.require();
        List<UtenteTenant> utenti = identity.listUsers(tenantId);
        Map<String, List<String>> perUtente = ruoli.ruoliPerUtente();
        Map<String, Instant> inviti = ultimiInviti(tenantId);
        return utenti.stream().map(u -> UtenteElenco.da(conRuoli(u, perUtente.getOrDefault(u.id(), List.of())),
                inviti.get(u.id()))).toList();
    }

    /**
     * Ultimo invito partito per utente. Le righe {@code user.invite} scritte prima della voce 2.11c non hanno
     * {@code emailSent}: allora l'invito partiva sempre, quindi valgono come inviate.
     */
    private Map<String, Instant> ultimiInviti(UUID tenantId) {
        Map<String, Instant> inviti = new HashMap<>();
        tx.executeWithoutResult(status -> jdbc.query("""
                SELECT details->>'userId' AS user_id, max(created_at) AS sent_at FROM audit_utenti
                WHERE tenant_id = ? AND (action = 'user.reinvite'
                   OR (action = 'user.invite' AND coalesce((details->>'emailSent')::boolean, true)))
                GROUP BY details->>'userId'
                """, rs -> {
            inviti.put(rs.getString("user_id"), rs.getTimestamp("sent_at").toInstant());
        }, tenantId));
        return inviti;
    }

    /** Ruoli dell'azienda dal database: di sistema, standard e personalizzati, con l'etichetta. */
    public List<RuoloDisponibile> roles() {
        return ruoli.elenca().stream().map(r -> new RuoloDisponibile(r.code(), r.label(), r.kind())).toList();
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
     * Crea l'utente senza password e, se richiesto ({@code sendInvite} assente = sì), gli manda il link per
     * sceglierla. I ruoli si verificano PRIMA di creare l'utente (esistono, nessuna escalation), poi si scrivono nel
     * database (il provider non ha ruoli).
     */
    public EsitoInvito invite(InvitoInput input, GestioneRuoliService.Attore attore, String actorName) {
        UUID tenantId = ContestoTenant.require();
        Set<String> codici = validaRuoli(input.roles());
        ruoli.verificaAssegnabili(codici, attore);
        int maxUsers = entitlements.current().maxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti del piano (" + maxUsers + "): chiedi un piano più ampio");
        }
        UtenteTenant user = crea(tenantId, new NuovoUtenteTenant(input.email().trim(), input.firstName().trim(),
                input.lastName().trim()), codici, attore);
        boolean invia = !Boolean.FALSE.equals(input.sendInvite());
        String errore = null;
        if (invia) {
            // L'utente esiste già: se la posta non parte non è un errore dell'operazione, ma un invito da reinviare.
            try {
                identity.inviaInvito(tenantId, user.id());
            } catch (AmministrazioneIdentitaException e) {
                if (e.kind() != AmministrazioneIdentitaException.Kind.UNAVAILABLE) {
                    // L'utente è creato comunque: resta nel registro, con l'invito da mandare.
                    registraCreazione(tenantId, attore.id(), actorName, user, false, null);
                    throw e;
                }
                errore = e.getMessage();
            }
        }
        boolean inviato = invia && errore == null;
        registraCreazione(tenantId, attore.id(), actorName, user, inviato, null);
        return new EsitoInvito(user, inviato, errore);
    }

    /**
     * Una riga dell'importazione da file (voce 2.11c): crea l'utente senza mandare l'email d'invito, che si manda poi
     * dalla pagina. Il limite del piano e i ruoli assegnabili li ha già verificati chi ha avviato l'importazione.
     */
    UtenteTenant creaDaImportazione(UUID tenantId, NuovoUtenteTenant nuovo, Set<String> codici,
                                    GestioneRuoliService.Attore attore, String actorName, UUID importId) {
        UtenteTenant user = crea(tenantId, nuovo, codici, attore);
        registraCreazione(tenantId, attore.id(), actorName, user, false, importId);
        return user;
    }

    private UtenteTenant crea(UUID tenantId, NuovoUtenteTenant nuovo, Set<String> codici,
                              GestioneRuoliService.Attore attore) {
        UtenteTenant created = identity.createUser(tenantId, nuovo, null);
        try {
            ruoli.impostaRuoli(created.id(), codici, attore);
        } catch (RuntimeException e) {
            // Un ruolo tolto o un permesso perso tra la verifica e la scrittura: l'utente non resta attivo senza ruoli.
            try {
                identity.updateUser(tenantId, created.id(), false);
            } catch (RuntimeException compensation) {
                e.addSuppressed(compensation);
            }
            throw e;
        }
        UtenteTenant user = conRuoli(created, new ArrayList<>(codici));
        creaPersona(user, user.roles(), attore.id(), true);
        return user;
    }

    /** {@code emailSent} dice se l'invito è partito: l'elenco mostra chi non l'ha ancora ricevuto. */
    private void registraCreazione(UUID tenantId, String actorId, String actorName, UtenteTenant user,
                                   boolean emailSent, UUID importId) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        details.put("roles", user.roles());
        details.put("emailSent", emailSent);
        if (importId != null) {
            details.put("importId", importId);
        }
        record(tenantId, actorId, actorName, "user.invite", details);
    }

    /** Reinvia il link per scegliere la password. */
    public void reinvite(String userId, String actorId, String actorName) {
        UUID tenantId = ContestoTenant.require();
        UtenteTenant user = identity.listUsers(tenantId).stream()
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
        Set<String> nuoviRuoli = update.roles() == null ? null : validaRuoli(update.roles());
        List<UtenteTenant> utenti = identity.listUsers(tenantId);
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
        UtenteTenant user = identity.updateUser(tenantId, userId, update.enabled());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        if (update.enabled() != null && update.enabled() != current.enabled()) {
            details.put("enabled", update.enabled());
            // I ruoli hanno già il loro registro (audit_ruoli e audit_utenti, una riga per ruolo): qui solo lo stato.
            record(tenantId, attore.id(), actorName, update.enabled() ? "user.enable" : "user.disable", details);
        }
        List<String> ruoliOra = ruoli.ruoliPerUtente().getOrDefault(userId, List.of());
        if (nuoviRuoli != null) {
            creaPersona(user, ruoliOra, attore.id(), false);
        }
        return conRuoli(user, ruoliOra);
    }

    private static final Logger LOG = LoggerFactory.getLogger(UtentiAziendaService.class);

    /**
     * Gli utenti operaio, caposquadra e subappaltatore compaiono nell'elenco personale di Maestranze (voce 1.12a). Un errore qui non
     * deve mai impedire di creare o modificare l'utente: si registra e basta (la riga si recupera con l'allineamento).
     * Solo all'invito (email appena scritta dall'amministratore) una scheda esistente con la stessa email viene
     * collegata invece di crearne una nuova (voce 1.12f).
     */
    private void creaPersona(UtenteTenant u, List<String> codici, String attoreId, boolean invito) {
        try {
            persone.creaDaUtente(u.id(), u.username(), u.firstName(), u.lastName(), u.email(), u.enabled(), codici,
                    attoreId, invito);
        } catch (RuntimeException e) {
            LOG.warn("Scheda persona non creata per l'utente {}: {}", u.id(), e.toString());
        }
    }

    /** Crea le schede mancanti per gli utenti operaio, caposquadra e subappaltatore già presenti (idempotente). Ritorna quante. */
    public int allineaPersone(String attoreId) {
        UUID tenantId = ContestoTenant.require();
        Map<String, List<String>> perUtente = ruoli.ruoliPerUtente();
        int create = 0;
        for (UtenteTenant u : identity.listUsers(tenantId)) {
            List<String> codici = perUtente.getOrDefault(u.id(), List.of());
            try {
                if (persone.creaDaUtente(u.id(), u.username(), u.firstName(), u.lastName(), u.email(), u.enabled(),
                        codici, attoreId)) {
                    create++;
                }
            } catch (RuntimeException e) {
                LOG.warn("Scheda persona non creata per l'utente {}: {}", u.id(), e.toString());
            }
        }
        return create;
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
