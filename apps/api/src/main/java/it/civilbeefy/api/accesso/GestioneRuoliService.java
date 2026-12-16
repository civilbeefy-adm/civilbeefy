package it.civilbeefy.api.accesso;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.BiConsumer;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.AggiornamentoModelloDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.AssegnazioneDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.NuovoRuoloInput;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.PermessoConcedibileDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloInput;
import it.civilbeefy.api.licenze.Abilitazioni;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.licenze.Licenza;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ruoli e assegnazioni gestiti dall'amministratore dell'azienda (ADR 0035, sezioni 6 e 9, voce 2.5).
 *
 * <p>Regole, tutte verificate qui e non nel frontend:
 * <ul>
 *   <li>L'azienda è sempre quella del token ({@link ContestoTenant}); nessun metodo riceve un id di azienda.</li>
 *   <li>Ogni scrittura è una sola transazione che prende il blocco sull'azienda (advisory e
 *       {@code SELECT … FOR NO KEY UPDATE}): le scritture della stessa azienda si serializzano anche tra istanze,
 *       quindi il controllo «resta almeno un titolare del ruolo di sistema» non si può aggirare con due
 *       richieste concorrenti.</li>
 *   <li>Nessuna escalation: si può aggiungere a un ruolo, o assegnare, solo ciò che chi agisce ha già. Il
 *       ruolo di sistema lo assegna e lo toglie solo chi ne è titolare. Togliere permessi o ruoli è sempre
 *       consentito a chi ha {@code roles:manage}.</li>
 *   <li>Un permesso che il piano dell'azienda esclude non si può aggiungere a un ruolo (non avrebbe effetto).</li>
 *   <li>Ogni modifica scrive in {@code audit_ruoli} con origine fissa {@code tenant_admin} (mai presa dalla
 *       richiesta) e, <em>dopo</em> il commit, espelle la cache dei permessi.</li>
 * </ul>
 *
 * <p>L'utente a cui si assegna un ruolo deve esistere nell'azienda ({@link VerificaUtentiAzienda}).
 * «Titolare» del ruolo di sistema = riga in {@code user_roles} con quel ruolo. Non si guarda se l'utente
 * è attivo nel provider di identità (punto aperto dell'ADR): una persona disattivata conta ancora, e se è
 * l'ultima il rimedio è la console di piattaforma (voce 2.6).
 */
@Service
public class GestioneRuoliService {

    /** Origine fissa delle scritture di questo servizio: non viene mai dalla richiesta. */
    static final String ORIGINE = "tenant_admin";

    /** Origine fissa delle scritture della console di piattaforma (voce 2.6): mai dalla richiesta. */
    static final String ORIGINE_PIATTAFORMA = "platform_admin";

    /** Origine delle scritture fatte dal sistema, come il ruolo del caposquadra (voce 1.12s). */
    static final String ORIGINE_SISTEMA = "system";

    static final String CAPOSQUADRA = "caposquadra";
    static final String OPERAIO = "operaio";

    private static final Logger log = LoggerFactory.getLogger(GestioneRuoliService.class);

    private static final Pattern UTENTE = Pattern.compile("[A-Za-z0-9._:@-]{1,128}");

    /** Chi agisce: il {@code sub} e le autorità con cui ha superato {@code @PreAuthorize}. */
    public record Attore(String id, Collection<String> autorita) {
    }

    /**
     * Chi scrive e per quale azienda. Per l'azienda ({@code piattaforma = false}) valgono tutte le regole; la
     * console di piattaforma è l'operatore del prodotto: non è soggetta alla regola «nessuna escalation» né
     * all'obbligo di essere titolare del ruolo di sistema (il rimedio di emergenza), ma l'ultimo titolare e il
     * piano dell'azienda valgono anche per lei. {@code registro}, se presente, riceve (nella stessa transazione)
     * azione e dettagli di ogni modifica, per {@code platform_audit}.
     */
    private record Contesto(UUID tenantId, Attore attore, String origine, boolean piattaforma,
            BiConsumer<String, Map<String, Object>> registro) {
    }

    private record RuoloDb(UUID id, String codice, String etichetta, String tipo, boolean personalizzato,
            String ambito, long versione, String modello, Integer versioneModello, Integer ignorata, Integer livello) {
    }

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final CatalogoPermessi catalogo;
    private final AbilitazioniService abilitazioni;
    private final PermessiEffettiviService permessiEffettivi;
    private final VerificaUtentiAzienda utenti;
    private final LicenzaRepository licenze;
    private final Clock clock;

    public GestioneRuoliService(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
            CatalogoPermessi catalogo, AbilitazioniService abilitazioni, PermessiEffettiviService permessiEffettivi,
            VerificaUtentiAzienda utenti, LicenzaRepository licenze, Clock clock) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.catalogo = catalogo;
        this.abilitazioni = abilitazioni;
        this.permessiEffettivi = permessiEffettivi;
        this.utenti = utenti;
        this.licenze = licenze;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- letture

    /**
     * Ruoli dell'azienda per la pagina dei ruoli e per l'assegnazione agli utenti. I ruoli standard il cui modello
     * non esiste più nel codice (es. gli ex ruoli base {@code operator} e {@code viewer}) si vedono solo se hanno
     * ancora utenti, per poterli riassegnare.
     */
    public List<RuoloDto> elenca() {
        return visibili(elencaDi(ContestoTenant.require()));
    }

    /** Esclude i ruoli standard il cui modello non esiste più e che non hanno utenti. */
    private static List<RuoloDto> visibili(List<RuoloDto> ruoli) {
        return ruoli.stream()
                .filter(r -> !("standard".equals(r.kind()) && ModelliRuolo.trova(r.templateCode()).isEmpty()
                        && r.userCount() == 0))
                .toList();
    }

    private List<RuoloDto> elencaDi(UUID tenantId) {
        return tx.execute(status -> {
            Map<UUID, Set<String>> permessi = permessiPerRuolo(tenantId);
            Map<UUID, Integer> utenti = new HashMap<>();
            jdbc.query("SELECT role_id, count(*) AS n FROM user_roles WHERE tenant_id = ? GROUP BY role_id", rs -> {
                utenti.put(UUID.fromString(rs.getString("role_id")), rs.getInt("n"));
            }, tenantId);
            return ruoli(tenantId).stream()
                    .sorted(Comparator.comparing(RuoloDb::tipo).thenComparing(RuoloDb::codice))
                    .map(r -> dto(r, permessi, utenti.getOrDefault(r.id(), 0))).toList();
        });
    }

    /** Il catalogo con, per ogni permesso, se chi agisce può concederlo ora (lo ha e il piano lo include). */
    public List<PermessoConcedibileDto> permessiConcedibili(Attore attore) {
        UUID tenantId = ContestoTenant.require();
        Set<String> funzioni = funzioniDelPiano(ctxAzienda(attore));
        Set<String> posseduti = tx.execute(status -> permessiDi(ctxAzienda(attore)));
        return catalogo.tutti().stream().map(p -> {
            String motivo = null;
            if (!posseduti.contains(p.codice())) {
                motivo = "non lo hai";
            } else if (p.funzionalita() != null && !funzioni.contains(p.funzionalita())) {
                motivo = "escluso dal piano";
            }
            return new PermessoConcedibileDto(p.codice(), p.modulo(), p.livello().name(), p.etichetta(),
                    new TreeSet<>(p.implica()), p.soloInterfaccia(), motivo == null, motivo);
        }).toList();
    }

    /** Ruoli assegnati a ogni utente (solo {@code sub} e codici). */
    public List<AssegnazioneDto> assegnazioni() {
        return assegnazioniDi(ContestoTenant.require());
    }

    private List<AssegnazioneDto> assegnazioniDi(UUID tenantId) {
        return tx.execute(status -> {
            Map<String, List<String>> perUtente = new LinkedHashMap<>();
            jdbc.query("""
                    SELECT ur.user_id, r.code FROM user_roles ur
                    JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                    WHERE ur.tenant_id = ? ORDER BY ur.user_id, r.code
                    """, rs -> {
                perUtente.computeIfAbsent(rs.getString("user_id"), k -> new ArrayList<>()).add(rs.getString("code"));
            }, tenantId);
            return perUtente.entrySet().stream().map(e -> new AssegnazioneDto(e.getKey(), e.getValue())).toList();
        });
    }

    // ---------------------------------------------------------------- ruoli

    public RuoloDto crea(NuovoRuoloInput input, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        // Nessuno ha ancora il ruolo: non c'è nulla da espellere dalla cache.
        return tx.execute(status -> {
            bloccaAzienda(ctx.tenantId());
            return creaInTx(ctx, input.code(), input.label().trim(), input.permissions(), input.dataScope(),
                    input.hierarchyLevel());
        });
    }

    public RuoloDto modifica(String codice, RuoloInput input, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        boolean[] cambiato = {false};
        RuoloDto risultato = tx.execute(status -> {
            bloccaAzienda(ctx.tenantId());
            return modificaInTx(ctx, codice, input.label(), input.permissions(), input.dataScope(), input.version(),
                    cambiato);
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliAzienda(ctx.tenantId());
        }
        return risultato;
    }

    /**
     * Sostituisce la gerarchia dei ruoli visibili, escluso quello di sistema: {@code livelli} elenca i codici per livello, dall'alto. Non
     * cambia i permessi di nessun ruolo, quindi non tocca la versione dei ruoli né la cache dei permessi.
     */
    public List<RuoloDto> impostaGerarchia(GestioneRuoliDtos.GerarchiaInput input, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        tx.executeWithoutResult(status -> {
            bloccaAzienda(ctx.tenantId());
            Set<String> visibili = new HashSet<>();
            visibili(elencaDi(ctx.tenantId())).stream().filter(r -> !"system".equals(r.kind()))
                    .forEach(r -> visibili.add(r.code()));
            Set<String> indicati = new HashSet<>();
            for (List<String> livello : input.levels()) {
                for (String codice : livello) {
                    if (ModelliRuolo.CODICE_SISTEMA.equals(codice)) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Il ruolo di sistema non fa parte della gerarchia");
                    }
                    if (!visibili.contains(codice)) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ruolo sconosciuto: " + codice);
                    }
                    if (!indicati.add(codice)) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Il ruolo " + codice + " compare più volte nella gerarchia");
                    }
                }
            }
            if (!indicati.equals(visibili)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "La gerarchia deve contenere tutti i ruoli dell'azienda");
            }
            for (int i = 0; i < input.levels().size(); i++) {
                for (String codice : input.levels().get(i)) {
                    jdbc.update("UPDATE tenant_roles SET hierarchy_level = ?, updated_at = now(), updated_by = ? "
                            + "WHERE tenant_id = ? AND code = ?", i, ctx.attore().id(), ctx.tenantId(), codice);
                }
            }
            audit(ctx, "role.update", null, null, Map.of("hierarchy", input.levels()));
        });
        return visibili(elencaDi(ctx.tenantId()));
    }

    /** Elimina un ruolo personalizzato non assegnato. Idempotente: un ruolo che non c'è più non è un errore. */
    public void elimina(String codice, Attore attore) {
        eliminaDi(ctxAzienda(attore), codice);
    }

    private RuoloDto creaInTx(Contesto ctx, String codice, String etichetta, Set<String> permessi, String dataScope,
            Integer livello) {
        UUID tenantId = ctx.tenantId();
        Set<String> richiesti = espandi(permessi);
        if (trova(tenantId, codice) != null || riservato(codice)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Esiste già un ruolo con questo codice");
        }
        verificaConcessione(richiesti, permessiDi(ctx), funzioniDelPiano(ctx));
        UUID id = UUID.randomUUID();
        String ambito = dataScope == null ? "all" : dataScope;
        jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind, data_scope, hierarchy_level, "
                + "created_by, updated_by) VALUES (?, ?, ?, ?, 'custom', ?, ?, ?, ?)", id, tenantId, codice, etichetta,
                ambito, livello == null ? ModelliRuolo.LIVELLO_BASE : livello, ctx.attore().id(), ctx.attore().id());
        richiesti.forEach(p -> jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, "
                + "permission_code) VALUES (?, ?, ?)", tenantId, id, p));
        audit(ctx, "role.create", codice, null, Map.of("added", new TreeSet<>(richiesti), "dataScope", ambito));
        return dto(trova(tenantId, codice), permessiPerRuolo(tenantId), 0);
    }

    private RuoloDto modificaInTx(Contesto ctx, String codice, String etichettaRichiesta, Set<String> permessi,
            String dataScope, Long versione, boolean[] cambiato) {
        UUID tenantId = ctx.tenantId();
        Set<String> richiesti = espandi(permessi);
        RuoloDb ruolo = trovaOppure404(tenantId, codice);
        if ("system".equals(ruolo.tipo())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il ruolo di sistema non si modifica");
        }
        if (versione != null && versione != ruolo.versione()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Il ruolo è stato modificato da un altro utente: ricarica i dati e riprova");
        }
        Set<String> attuali = permessiPerRuolo(tenantId).getOrDefault(ruolo.id(), Set.of());
        Set<String> aggiunti = new TreeSet<>(richiesti);
        aggiunti.removeAll(attuali);
        Set<String> tolti = new TreeSet<>(attuali);
        tolti.removeAll(richiesti);
        // Solo ciò che si aggiunge è una concessione: i permessi già presenti restano, anche se il piano li
        // esclude o chi agisce non li ha, e toglierli è sempre ammesso.
        verificaConcessione(aggiunti, permessiDi(ctx), funzioniDelPiano(ctx));
        String etichetta = etichettaRichiesta == null ? ruolo.etichetta() : etichettaRichiesta.trim();
        String ambito = dataScope == null ? ruolo.ambito() : dataScope;
        boolean etichettaCambiata = !etichetta.equals(ruolo.etichetta());
        boolean ambitoCambiato = !ambito.equals(ruolo.ambito());
        if (aggiunti.isEmpty() && tolti.isEmpty() && !etichettaCambiata && !ambitoCambiato) {
            return dto(ruolo, permessiPerRuolo(tenantId), utentiDel(tenantId, ruolo.id()));
        }
        tolti.forEach(p -> jdbc.update("DELETE FROM tenant_role_permissions WHERE tenant_id = ? AND role_id = ? "
                + "AND permission_code = ?", tenantId, ruolo.id(), p));
        aggiunti.forEach(p -> jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, "
                + "permission_code) VALUES (?, ?, ?)", tenantId, ruolo.id(), p));
        jdbc.update("UPDATE tenant_roles SET label = ?, data_scope = ?, version = version + 1, "
                + "customized = (customized OR kind = 'standard'), updated_at = now(), updated_by = ? "
                + "WHERE tenant_id = ? AND id = ?", etichetta, ambito, ctx.attore().id(), tenantId, ruolo.id());
        Map<String, Object> dettagli = new LinkedHashMap<>();
        dettagli.put("added", aggiunti);
        dettagli.put("removed", tolti);
        dettagli.put("labelChanged", etichettaCambiata);
        dettagli.put("dataScopeChanged", ambitoCambiato);
        if (ruolo.versioneModello() != null) {
            dettagli.put("templateVersion", ruolo.versioneModello());
        }
        audit(ctx, "role.update", codice, null, dettagli);
        cambiato[0] = true;
        return dto(trovaOppure404(tenantId, codice), permessiPerRuolo(tenantId), utentiDel(tenantId, ruolo.id()));
    }

    private void eliminaDi(Contesto ctx, String codice) {
        UUID tenantId = ctx.tenantId();
        boolean[] eliminato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(tenantId);
            RuoloDb ruolo = trova(tenantId, codice);
            if (ruolo == null) {
                return;
            }
            if (!"custom".equals(ruolo.tipo())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "I ruoli standard e di sistema non si eliminano (quelli standard si possono personalizzare)");
            }
            if (utentiDel(tenantId, ruolo.id()) > 0) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Il ruolo è assegnato a degli utenti: toglilo prima a tutti");
            }
            Set<String> permessi = permessiPerRuolo(tenantId).getOrDefault(ruolo.id(), Set.of());
            jdbc.update("DELETE FROM tenant_roles WHERE tenant_id = ? AND id = ?", tenantId, ruolo.id());
            audit(ctx, "role.delete", codice, null, Map.of("removed", new TreeSet<>(permessi)));
            eliminato[0] = true;
        });
        if (eliminato[0]) {
            permessiEffettivi.espelliAzienda(tenantId);
        }
    }

    // ---------------------------------------------------------------- assegnazioni

    /** Assegna il ruolo all'utente. Idempotente: se l'utente lo ha già non si scrive nulla. */
    public void assegna(String codice, String utente, Attore attore) {
        assegnaDi(ctxAzienda(attore), codice, utente, Map.of());
    }

    /** Toglie il ruolo all'utente. Idempotente. L'ultimo titolare del ruolo di sistema non può perderlo. */
    public void togli(String codice, String utente, Attore attore) {
        togliDi(ctxAzienda(attore), codice, utente);
    }

    private void assegnaDi(Contesto ctx, String codice, String utente, Map<String, Object> dettagli) {
        UUID tenantId = ctx.tenantId();
        validaUtente(utente);
        // Fuori dalla transazione e dal blocco: è una chiamata al provider. Un utente che non c'è (o è di un'altra
        // azienda) non riceve ruoli: contare come titolare un identificativo inventato aggirerebbe «almeno un titolare».
        if (!utenti.esiste(tenantId, utente)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato");
        }
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(tenantId);
            cambiato[0] = assegnaInTx(ctx, codice, utente, dettagli);
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliUtente(tenantId, utente);
        }
    }

    /** Dentro la transazione e il blocco dell'azienda. {@code true} se ha scritto qualcosa. */
    private boolean assegnaInTx(Contesto ctx, String codice, String utente, Map<String, Object> dettagli) {
        UUID tenantId = ctx.tenantId();
        RuoloDb ruolo = trovaOppure404(tenantId, codice);
        if ("system".equals(ruolo.tipo())) {
            richiediTitolare(ctx);
        } else {
            Set<String> daConcedere = permessiPerRuolo(tenantId).getOrDefault(ruolo.id(), Set.of());
            verificaConcessione(daConcedere, permessiDi(ctx), null);
        }
        return inserisci(ctx, ruolo, utente, dettagli);
    }

    /** Scrive l'assegnazione e l'audit, senza controlli (li fa il chiamante). {@code true} se ha scritto. */
    private boolean inserisci(Contesto ctx, RuoloDb ruolo, String utente, Map<String, Object> dettagli) {
        int righe = jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_by) "
                + "VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", ctx.tenantId(), utente, ruolo.id(), ctx.attore().id());
        if (righe == 0) {
            return false;
        }
        audit(ctx, "role.assign", ruolo.codice(), utente, dettagli);
        auditUtenti(ctx, "user.role", Map.of("userId", utente, "role", ruolo.codice(), "assigned", true));
        return true;
    }

    private void togliDi(Contesto ctx, String codice, String utente) {
        UUID tenantId = ctx.tenantId();
        validaUtente(utente);
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(tenantId);
            cambiato[0] = togliInTx(ctx, codice, utente);
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliUtente(tenantId, utente);
        }
    }

    private boolean togliInTx(Contesto ctx, String codice, String utente) {
        UUID tenantId = ctx.tenantId();
        RuoloDb ruolo = trova(tenantId, codice);
        if (ruolo == null) {
            return false;
        }
        if ("system".equals(ruolo.tipo())) {
            richiediTitolare(ctx);
            Boolean ce = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM user_roles WHERE tenant_id = ? "
                    + "AND role_id = ? AND user_id = ?)", Boolean.class, tenantId, ruolo.id(), utente);
            if (Boolean.TRUE.equals(ce) && utentiDel(tenantId, ruolo.id()) <= 1) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Deve restare almeno un titolare del ruolo di sistema");
            }
        }
        return rimuovi(ctx, ruolo, utente, Map.of());
    }

    /** Toglie l'assegnazione e scrive l'audit, senza controlli (li fa il chiamante). {@code true} se ha tolto. */
    private boolean rimuovi(Contesto ctx, RuoloDb ruolo, String utente, Map<String, Object> dettagli) {
        int righe = jdbc.update("DELETE FROM user_roles WHERE tenant_id = ? AND role_id = ? AND user_id = ?",
                ctx.tenantId(), ruolo.id(), utente);
        if (righe == 0) {
            return false;
        }
        audit(ctx, "role.unassign", ruolo.codice(), utente, dettagli);
        auditUtenti(ctx, "user.role", Map.of("userId", utente, "role", ruolo.codice(), "assigned", false));
        return true;
    }

    // ---------------------------------------------------------------- ruolo del caposquadra (voce 1.12s)

    /**
     * Allinea il ruolo {@code caposquadra} alla nomina in «Gestione squadre» (ADR 0066, punto 9): è un'azione di
     * sistema (origine {@code system}, attore = chi ha nominato o revocato) che tocca solo {@code caposquadra} e
     * {@code operaio}, quindi senza la regola «nessuna escalation»: il capocantiere nomina un caposquadra anche se
     * non possiede tutti i permessi di quel ruolo.
     * <ul>
     *   <li>Nomina: l'utente riceve {@code caposquadra}; se aveva il solo {@code operaio} lo perde, gli altri ruoli
     *       restano. L'utente deve esistere in questa azienda ({@link VerificaUtentiAzienda}): il {@code user_id}
     *       della scheda persona lo scrive chi gestisce il personale, e un identificativo inventato o di un'altra
     *       azienda non riceve ruoli.</li>
     *   <li>Revoca: si toglie {@code caposquadra}; se non resta alcun ruolo l'utente torna {@code operaio}.</li>
     * </ul>
     * Gira nella transazione del chiamante, se c'è (il salvataggio della scheda persona), e svuota la cache dei
     * permessi dopo il commit. Se l'azienda non ha il ruolo, o l'utente non è dell'azienda, non fa nulla.
     */
    public void allineaCaposquadra(String utente, boolean caposquadra, String attore) {
        UUID tenantId = ContestoTenant.require();
        if (utente == null || !UTENTE.matcher(utente).matches()) {
            return;
        }
        if (caposquadra && !esisteNellAzienda(tenantId, utente)) {
            return;
        }
        Contesto ctx = new Contesto(tenantId, new Attore(attore, List.of()), ORIGINE_SISTEMA, false, null);
        Map<String, Object> dettagli = Map.of("reason", "team_leader");
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            // Solo il blocco advisory: la riga dell'azienda è già in KEY SHARE (chiave esterna di workers) nella
            // transazione del chiamante. Il ruolo di sistema qui non si tocca, quindi non serve altro.
            bloccaRuoli(tenantId);
            Map<String, RuoloDb> azienda = ruoliPerCodice(tenantId);
            RuoloDb capo = azienda.get(CAPOSQUADRA);
            RuoloDb operaio = azienda.get(OPERAIO);
            if (capo == null || "system".equals(capo.tipo())) {
                log.warn("Ruolo caposquadra assente nell'azienda {}: nomina senza ruolo", tenantId);
                return;
            }
            Set<String> attuali = new HashSet<>(ruoliPerUtenteDi(tenantId).getOrDefault(utente, List.of()));
            if (caposquadra) {
                cambiato[0] = inserisci(ctx, capo, utente, dettagli);
                if (operaio != null && attuali.equals(Set.of(OPERAIO))) {
                    cambiato[0] |= rimuovi(ctx, operaio, utente, dettagli);
                }
            } else if (rimuovi(ctx, capo, utente, dettagli)) {
                cambiato[0] = true;
                if (operaio != null && attuali.equals(Set.of(CAPOSQUADRA))) {
                    inserisci(ctx, operaio, utente, dettagli);
                }
            }
        });
        if (cambiato[0]) {
            espelliDopoIlCommit(tenantId, utente);
        }
    }

    /**
     * L'utente esiste nel provider di identità per questa azienda. Se il provider non risponde la nomina resta valida
     * senza ruolo (log): la scheda persona non deve fallire, né la outbox ripeterla all'infinito.
     */
    private boolean esisteNellAzienda(UUID tenantId, String utente) {
        try {
            if (utenti.esiste(tenantId, utente)) {
                return true;
            }
            log.info("Nessun ruolo caposquadra: l'utente collegato alla scheda non è di questa azienda");
        } catch (RuntimeException e) {
            log.warn("Nessun ruolo caposquadra: provider di identità non raggiungibile ({})", e.getMessage());
        }
        return false;
    }

    private void espelliDopoIlCommit(UUID tenantId, String utente) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            permessiEffettivi.espelliUtente(tenantId, utente);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                permessiEffettivi.espelliUtente(tenantId, utente);
            }
        });
    }

    // ---------------------------------------------------------------- utenti dell'azienda (voce 2.7)

    /** Ruoli (codici) di ogni utente dell'azienda, dal database. Solo {@code sub} e codici, nessun dato personale. */
    public Map<String, List<String>> ruoliPerUtente() {
        return tx.execute(status -> ruoliPerUtenteDi(ContestoTenant.require()));
    }

    /** Utenti (sub) che hanno il ruolo di sistema. */
    public Set<String> titolari() {
        UUID tenantId = ContestoTenant.require();
        return new HashSet<>(tx.execute(status -> jdbc.queryForList("""
                SELECT ur.user_id FROM user_roles ur
                JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = ? AND r.kind = 'system'
                """, String.class, tenantId)));
    }

    /**
     * Verifica, senza scrivere, che l'attore possa assegnare questi ruoli: esistono nell'azienda (400), il ruolo
     * di sistema lo concede solo un titolare (403) e nessun permesso supera quelli dell'attore (403). Serve a
     * rifiutare un invito prima di creare l'utente nel provider.
     */
    public void verificaAssegnabili(Set<String> codici, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        tx.executeWithoutResult(status -> {
            Map<String, RuoloDb> azienda = ruoliPerCodice(ctx.tenantId());
            Map<UUID, Set<String>> permessi = permessiPerRuolo(ctx.tenantId());
            Set<String> posseduti = null;
            for (String codice : new TreeSet<>(codici)) {
                RuoloDb ruolo = ruoloOppure400(azienda, codice);
                if ("system".equals(ruolo.tipo())) {
                    richiediTitolare(ctx);
                } else {
                    if (posseduti == null) {
                        posseduti = permessiDi(ctx);
                    }
                    verificaConcessione(permessi.getOrDefault(ruolo.id(), Set.of()), posseduti, null);
                }
            }
        });
    }

    /**
     * Sostituisce TUTTI i ruoli dell'utente con {@code codici}, in una sola transazione con il blocco
     * dell'azienda: stesse regole di {@link #assegna} e {@link #togli} (nessuna escalation, ultimo titolare,
     * audit {@code tenant_admin}) e cache dei permessi espulsa dopo il commit. Un utente può avere più ruoli: i
     * permessi sono l'unione. L'esistenza dell'utente la garantisce il chiamante (l'ha appena letto dal
     * provider). Restituisce {@code true} se qualcosa è cambiato.
     */
    public boolean impostaRuoli(String utente, Set<String> codici, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        validaUtente(utente);
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(ctx.tenantId());
            Map<String, RuoloDb> azienda = ruoliPerCodice(ctx.tenantId());
            for (String codice : codici) {
                ruoloOppure400(azienda, codice);
            }
            Set<String> attuali = new TreeSet<>(ruoliPerUtenteDi(ctx.tenantId()).getOrDefault(utente, List.of()));
            // Prima si aggiunge, poi si toglie: chi passa da un ruolo di sistema a un altro non resta mai a metà.
            for (String codice : new TreeSet<>(codici)) {
                if (!attuali.contains(codice)) {
                    cambiato[0] |= assegnaInTx(ctx, codice, utente, Map.of());
                }
            }
            for (String codice : attuali) {
                if (!codici.contains(codice)) {
                    cambiato[0] |= togliInTx(ctx, codice, utente);
                }
            }
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliUtente(ctx.tenantId(), utente);
        }
        return cambiato[0];
    }

    private Map<String, RuoloDb> ruoliPerCodice(UUID tenantId) {
        Map<String, RuoloDb> perCodice = new HashMap<>();
        ruoli(tenantId).forEach(r -> perCodice.put(r.codice(), r));
        return perCodice;
    }

    private static RuoloDb ruoloOppure400(Map<String, RuoloDb> azienda, String codice) {
        RuoloDb ruolo = azienda.get(codice);
        if (ruolo == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ruolo inesistente: " + codice);
        }
        return ruolo;
    }

    /** Tutti i ruoli di ogni utente (codici), dal database, in ordine di codice. */
    private Map<String, List<String>> ruoliPerUtenteDi(UUID tenantId) {
        Map<String, List<String>> perUtente = new HashMap<>();
        jdbc.query("""
                SELECT ur.user_id, r.code FROM user_roles ur
                JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = ? ORDER BY r.code
                """, rs -> {
            perUtente.computeIfAbsent(rs.getString("user_id"), k -> new ArrayList<>()).add(rs.getString("code"));
        }, tenantId);
        return perUtente;
    }

    // ---------------------------------------------------------------- console di piattaforma (voce 2.6)

    /**
     * Scritture della console di piattaforma su QUALUNQUE azienda (ADR 0035, sezioni 6 e 9). Il chiamante fissa
     * il contesto worker {@code platform-admin} (la RLS lo richiede) e verifica che l'azienda esista; qui si
     * riusano le stesse regole dell'API dell'azienda (blocco di riga, ultimo titolare, piano, codici riservati)
     * con queste differenze: origine {@code platform_admin} fissa, nessuna regola di escalation, il ruolo di
     * sistema lo può assegnare e togliere anche chi non ne è titolare. {@code registro} riceve (nella stessa
     * transazione) le modifiche per {@code platform_audit}.
     */
    public final class Piattaforma {

        private final Contesto ctx;

        private Piattaforma(UUID tenantId, String amministratore,
                BiConsumer<String, Map<String, Object>> registro) {
            this.ctx = new Contesto(tenantId, new Attore(amministratore, List.of()), ORIGINE_PIATTAFORMA, true,
                    registro);
        }

        public List<RuoloDto> elenca() {
            return elencaDi(ctx.tenantId());
        }

        public List<AssegnazioneDto> assegnazioni() {
            return assegnazioniDi(ctx.tenantId());
        }

        /** Codici dei ruoli di ogni utente (di sistema, standard e personalizzati), dal database. */
        public Map<String, List<String>> ruoliPerUtente() {
            return tx.execute(status -> ruoliPerUtenteDi(ctx.tenantId()));
        }

        /**
         * Crea il ruolo se manca, altrimenti ne sostituisce i permessi (mantiene etichetta e ambito): un ruolo
         * di sistema non si modifica, i codici riservati non si creano.
         */
        public RuoloDto salva(String codice, Set<String> permessi) {
            boolean[] cambiato = {false};
            RuoloDto risultato = tx.execute(status -> {
                bloccaAzienda(ctx.tenantId());
                RuoloDb esistente = trova(ctx.tenantId(), codice);
                if (esistente == null) {
                    return creaInTx(ctx, codice, codice, permessi, null, null);
                }
                if (!"custom".equals(esistente.tipo())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "I ruoli standard e di sistema non si modificano dalla console come ruoli personalizzati");
                }
                return modificaInTx(ctx, codice, null, permessi, null, null, cambiato);
            });
            if (cambiato[0]) {
                permessiEffettivi.espelliAzienda(ctx.tenantId());
            }
            return risultato;
        }

        public void elimina(String codice) {
            eliminaDi(ctx, codice);
        }

        public void assegna(String codice, String utente) {
            assegnaDi(ctx, codice, utente, Map.of());
        }

        public void togli(String codice, String utente) {
            togliDi(ctx, codice, utente);
        }

        /**
         * Rimedio di emergenza (ADR 0035, sezione 6): fa dell'utente un titolare del ruolo di sistema. Solo
         * aggiunge, quindi non può togliere l'ultimo titolare. Restituisce {@code false} se lo era già.
         */
        public boolean rimedioTitolare(String utente) {
            boolean[] cambiato = {false};
            validaUtente(utente);
            if (!utenti.esiste(ctx.tenantId(), utente)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato");
            }
            tx.executeWithoutResult(status -> {
                bloccaAzienda(ctx.tenantId());
                cambiato[0] = assegnaInTx(ctx, ModelliRuolo.CODICE_SISTEMA, utente, Map.of("emergency", true));
                if (cambiato[0] && ctx.registro() != null) {
                    ctx.registro().accept("role.emergency-owner", Map.of("userId", utente));
                }
            });
            if (cambiato[0]) {
                permessiEffettivi.espelliUtente(ctx.tenantId(), utente);
            }
            return cambiato[0];
        }

        /**
         * Sostituisce TUTTI i ruoli dell'utente con {@code codici} (di sistema, standard o personalizzati, tutti
         * esistenti nell'azienda), in una sola transazione con il blocco dell'azienda; l'ultimo titolare del ruolo
         * di sistema non lo perde. L'utente deve esistere: lo verifica il chiamante.
         */
        public void impostaRuoli(String utente, Set<String> codici) {
            validaUtente(utente);
            boolean[] cambiato = {false};
            tx.executeWithoutResult(status -> {
                bloccaAzienda(ctx.tenantId());
                Map<String, RuoloDb> azienda = ruoliPerCodice(ctx.tenantId());
                for (String codice : codici) {
                    ruoloOppure400(azienda, codice);
                }
                Set<String> attuali = new TreeSet<>(ruoliPerUtenteDi(ctx.tenantId()).getOrDefault(utente, List.of()));
                for (String c : new TreeSet<>(codici)) {
                    if (!attuali.contains(c)) {
                        cambiato[0] |= assegnaInTx(ctx, c, utente, Map.of());
                    }
                }
                for (String c : attuali) {
                    if (!codici.contains(c)) {
                        cambiato[0] |= togliInTx(ctx, c, utente);
                    }
                }
            });
            if (cambiato[0]) {
                permessiEffettivi.espelliUtente(ctx.tenantId(), utente);
            }
        }
    }

    /** Punto d'ingresso della console: azienda, amministratore ({@code sub}) e registro di piattaforma. */
    public Piattaforma perPiattaforma(UUID tenantId, String amministratore,
            BiConsumer<String, Map<String, Object>> registro) {
        return new Piattaforma(tenantId, amministratore, registro);
    }

    // ---------------------------------------------------------------- interni

    private void bloccaAzienda(UUID tenantId) {
        bloccaRuoli(tenantId);
        // NO KEY UPDATE e non UPDATE: è compatibile con il KEY SHARE delle chiavi esterne verso tenants, così chi
        // inserisce righe dell'azienda (es. una scheda persona che poi aspetta bloccaRuoli) non va in deadlock.
        List<UUID> righe = jdbc.queryForList("SELECT id FROM tenants WHERE id = ? FOR NO KEY UPDATE", UUID.class,
                tenantId);
        if (righe.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Azienda non trovata");
        }
    }

    /** Blocco advisory delle scritture sui ruoli dell'azienda; lo stesso del riconciliatore dei modelli. */
    private void bloccaRuoli(UUID tenantId) {
        // Il riconciliatore non può bloccare la riga dell'azienda (RLS del worker): basta questo per metterli in fila.
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", rs -> {
        }, "ruoli:" + tenantId);
    }

    private Contesto ctxAzienda(Attore attore) {
        return new Contesto(ContestoTenant.require(), attore, ORIGINE, false, null);
    }

    /** Funzionalità del piano dell'azienda: dal tenant corrente, o (console) dalla licenza dell'azienda indicata. */
    private Set<String> funzioniDelPiano(Contesto ctx) {
        if (!ctx.piattaforma()) {
            return abilitazioni.current().features();
        }
        return licenze.findValid(ctx.tenantId(), clock.instant()).stream().findFirst()
                .map(Licenza::toEntitlements).orElseGet(Abilitazioni::none).features();
    }

    /** Chi agisce ha tutto il catalogo se è titolare del ruolo di sistema, altrimenti i permessi delle sue autorità. */
    private Set<String> permessiDi(Contesto ctx) {
        Attore attore = ctx.attore();
        if (ctx.piattaforma() || eTitolare(ctx.tenantId(), attore.id())) {
            return catalogo.tutti().stream().map(DefinizionePermesso::codice).collect(Collectors.toSet());
        }
        return attore.autorita().stream().filter(catalogo::contiene).collect(Collectors.toSet());
    }

    private boolean eTitolare(UUID tenantId, String utente) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM user_roles ur
                    JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                    WHERE ur.tenant_id = ? AND ur.user_id = ? AND r.kind = 'system')
                """, Boolean.class, tenantId, utente));
    }

    private void richiediTitolare(Contesto ctx) {
        if (!ctx.piattaforma() && !eTitolare(ctx.tenantId(), ctx.attore().id())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Il ruolo di sistema lo assegna e lo toglie solo chi ne è titolare");
        }
    }

    /**
     * Nessuna escalation: ogni permesso da concedere deve essere posseduto da chi agisce. Con {@code funzioni}
     * non nullo si rifiuta anche ciò che il piano dell'azienda esclude.
     */
    private void verificaConcessione(Set<String> daConcedere, Set<String> posseduti, Set<String> funzioni) {
        Set<String> inPiu = daConcedere.stream().filter(p -> !posseduti.contains(p))
                .collect(Collectors.toCollection(TreeSet::new));
        if (!inPiu.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Non puoi concedere permessi che non hai: " + String.join(", ", inPiu));
        }
        if (funzioni != null) {
            Set<String> esclusi = daConcedere.stream().filter(p -> {
                String richiesta = catalogo.trova(p).map(DefinizionePermesso::funzionalita).orElse(null);
                return richiesta != null && !funzioni.contains(richiesta);
            }).collect(Collectors.toCollection(TreeSet::new));
            if (!esclusi.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Il piano dell'azienda non include questi permessi: " + String.join(", ", esclusi));
            }
        }
    }

    /** Aggiunge i permessi implicati (modificare implica vedere) e rifiuta i codici che non sono nel catalogo. */
    private Set<String> espandi(Set<String> richiesti) {
        Set<String> risultato = new TreeSet<>();
        List<String> sconosciuti = new ArrayList<>();
        Set<String> daVedere = new HashSet<>(richiesti);
        while (!daVedere.isEmpty()) {
            String codice = daVedere.iterator().next();
            daVedere.remove(codice);
            var definizione = catalogo.trova(codice);
            if (definizione.isEmpty()) {
                sconosciuti.add(codice);
            } else if (risultato.add(codice)) {
                daVedere.addAll(definizione.get().implica());
            }
        }
        if (!sconosciuti.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Permessi non presenti nel catalogo: "
                    + String.join(", ", new TreeSet<>(sconosciuti)));
        }
        return risultato;
    }

    /** Codici del ruolo di sistema e dei modelli standard: restano di quei ruoli anche se l'azienda non li ha (ancora). */
    private static boolean riservato(String codice) {
        return ModelliRuolo.CODICE_SISTEMA.equals(codice) || "hierarchy".equals(codice)
                || ModelliRuolo.STANDARD.stream().anyMatch(m -> m.codice().equals(codice));
    }

    private static void validaUtente(String utente) {
        if (utente == null || !UTENTE.matcher(utente).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Identificativo utente non valido");
        }
    }

    private List<RuoloDb> ruoli(UUID tenantId) {
        return jdbc.query("SELECT id, code, label, kind, customized, data_scope, version, template_code, "
                + "template_version, ignored_template_version, hierarchy_level FROM tenant_roles WHERE tenant_id = ?", (rs, i) -> new RuoloDb(
                        UUID.fromString(rs.getString("id")), rs.getString("code"), rs.getString("label"),
                        rs.getString("kind"), rs.getBoolean("customized"), rs.getString("data_scope"),
                        rs.getLong("version"), rs.getString("template_code"),
                        (Integer) rs.getObject("template_version"), (Integer) rs.getObject("ignored_template_version"),
                        (Integer) rs.getObject("hierarchy_level")),
                tenantId);
    }

    /**
     * Livello nella gerarchia: quello scelto dall'azienda, altrimenti il predefinito del modello. Il ruolo di
     * sistema non ne ha: sta fuori dalla gerarchia.
     */
    private static Integer livello(RuoloDb r) {
        if ("system".equals(r.tipo())) {
            return null;
        }
        return r.livello() != null ? r.livello() : ModelliRuolo.livelloPredefinito(r.modello());
    }

    private RuoloDb trova(UUID tenantId, String codice) {
        return ruoli(tenantId).stream().filter(r -> r.codice().equals(codice)).findFirst().orElse(null);
    }

    private RuoloDb trovaOppure404(UUID tenantId, String codice) {
        RuoloDb ruolo = trova(tenantId, codice);
        if (ruolo == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Ruolo non trovato");
        }
        return ruolo;
    }

    private Map<UUID, Set<String>> permessiPerRuolo(UUID tenantId) {
        Map<UUID, Set<String>> permessi = new HashMap<>();
        jdbc.query("SELECT role_id, permission_code FROM tenant_role_permissions WHERE tenant_id = ?", rs -> {
            permessi.computeIfAbsent(UUID.fromString(rs.getString("role_id")), k -> new TreeSet<>())
                    .add(rs.getString("permission_code"));
        }, tenantId);
        return permessi;
    }

    private int utentiDel(UUID tenantId, UUID ruolo) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM user_roles WHERE tenant_id = ? AND role_id = ?",
                Integer.class, tenantId, ruolo);
        return n == null ? 0 : n;
    }

    private RuoloDto dto(RuoloDb r, Map<UUID, Set<String>> permessi, int utenti) {
        Set<String> codici = "system".equals(r.tipo())
                ? catalogo.tutti().stream().map(DefinizionePermesso::codice).collect(Collectors.toCollection(TreeSet::new))
                : new TreeSet<>(permessi.getOrDefault(r.id(), Set.of()));
        // I codici che il catalogo non conosce più si ignorano, come nel calcolo dei permessi effettivi.
        codici.removeIf(c -> !catalogo.contiene(c));
        // Il ruolo di sistema ha sempre l'etichetta del codice: le aziende create prima la salvarono come «Amministratore».
        String etichetta = "system".equals(r.tipo()) ? ModelliRuolo.ETICHETTA_SISTEMA : r.etichetta();
        return new RuoloDto(r.codice(), etichetta, r.tipo(), r.personalizzato(), r.ambito(), r.versione(),
                r.modello(), r.versioneModello(), codici, utenti, aggiornamentoModello(r, codici), livello(r));
    }

    /**
     * La differenza tra un ruolo standard personalizzato e la nuova versione del suo modello, finché
     * l'amministratore non ha deciso (voce 2.8). {@code null} se non c'è nulla da decidere.
     */
    private AggiornamentoModelloDto aggiornamentoModello(RuoloDb r, Set<String> attuali) {
        if (!"standard".equals(r.tipo()) || !r.personalizzato() || r.versioneModello() == null) {
            return null;
        }
        ModelloRuolo modello = ModelliRuolo.trova(r.modello()).orElse(null);
        if (modello == null || r.versioneModello() >= modello.versione()
                || (r.ignorata() != null && r.ignorata() >= modello.versione())) {
            return null;
        }
        Set<String> permessiModello = catalogo.conImplicati(modello.permessi());
        Set<String> aggiunti = new TreeSet<>(permessiModello);
        aggiunti.removeAll(attuali);
        Set<String> tolti = new TreeSet<>(attuali);
        tolti.removeAll(permessiModello);
        if (aggiunti.isEmpty() && tolti.isEmpty() && modello.ambito().equals(r.ambito())) {
            return null;
        }
        return new AggiornamentoModelloDto(modello.versione(), modello.etichetta(), modello.ambito(), aggiunti, tolti);
    }

    // ---------------------------------------------------------------- aggiornamento del modello (voce 2.8)

    /**
     * L'amministratore decide che cosa fare di una nuova versione del modello per un suo ruolo standard
     * personalizzato: {@code apply} riporta il ruolo al modello (permessi, ambito, etichetta; torna non
     * personalizzato), {@code ignore} ricorda la scelta per quella versione. Idempotente: se non c'è più nulla da
     * decidere per quella versione non cambia nulla. Valgono le regole delle altre scritture (nessuna escalation,
     * piano dell'azienda, origine {@code tenant_admin}).
     */
    public RuoloDto decidiAggiornamento(String codice, GestioneRuoliDtos.DecisioneModelloInput input, Attore attore) {
        Contesto ctx = ctxAzienda(attore);
        boolean[] cambiato = {false};
        RuoloDto risultato = tx.execute(status -> {
            bloccaAzienda(ctx.tenantId());
            UUID tenantId = ctx.tenantId();
            RuoloDb ruolo = trovaOppure404(tenantId, codice);
            ModelloRuolo modello = "standard".equals(ruolo.tipo()) ? ModelliRuolo.trova(ruolo.modello()).orElse(null)
                    : null;
            if (modello == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Il ruolo non ha un modello da aggiornare");
            }
            if (input.templateVersion() != modello.versione()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Il modello è cambiato: ricarica i dati e riprova");
            }
            if (ruolo.versioneModello() >= modello.versione() || !ruolo.personalizzato()) {
                // Nulla da decidere: già alla versione corrente, oppure non personalizzato (lo aggiorna il riconciliatore).
                return dto(ruolo, permessiPerRuolo(tenantId), utentiDel(tenantId, ruolo.id()));
            }
            Map<String, Object> dettagli = new LinkedHashMap<>();
            dettagli.put("fromVersion", ruolo.versioneModello());
            dettagli.put("toVersion", modello.versione());
            if ("ignore".equals(input.action())) {
                if (ruolo.ignorata() != null && ruolo.ignorata() >= modello.versione()) {
                    return dto(ruolo, permessiPerRuolo(tenantId), utentiDel(tenantId, ruolo.id()));
                }
                jdbc.update("UPDATE tenant_roles SET ignored_template_version = ? WHERE tenant_id = ? AND id = ?",
                        modello.versione(), tenantId, ruolo.id());
                audit(ctx, "template.ignore", codice, null, dettagli);
            } else {
                Set<String> attuali = permessiPerRuolo(tenantId).getOrDefault(ruolo.id(), Set.of());
                Set<String> richiesti = espandi(modello.permessi());
                Set<String> aggiunti = new TreeSet<>(richiesti);
                aggiunti.removeAll(attuali);
                Set<String> tolti = new TreeSet<>(attuali);
                tolti.removeAll(richiesti);
                verificaConcessione(aggiunti, permessiDi(ctx), funzioniDelPiano(ctx));
                tolti.forEach(p -> jdbc.update("DELETE FROM tenant_role_permissions WHERE tenant_id = ? "
                        + "AND role_id = ? AND permission_code = ?", tenantId, ruolo.id(), p));
                aggiunti.forEach(p -> jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, "
                        + "permission_code) VALUES (?, ?, ?)", tenantId, ruolo.id(), p));
                jdbc.update("UPDATE tenant_roles SET template_version = ?, label = ?, data_scope = ?, customized = false, "
                        + "version = version + 1, updated_at = now(), updated_by = ? WHERE tenant_id = ? AND id = ?",
                        modello.versione(), modello.etichetta(), modello.ambito(), ctx.attore().id(), tenantId,
                        ruolo.id());
                dettagli.put("added", aggiunti);
                dettagli.put("removed", tolti);
                audit(ctx, "template.apply", codice, null, dettagli);
                cambiato[0] = true;
            }
            return dto(trovaOppure404(tenantId, codice), permessiPerRuolo(tenantId), utentiDel(tenantId, ruolo.id()));
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliAzienda(ctx.tenantId());
        }
        return risultato;
    }

    private void audit(Contesto ctx, String azione, String ruolo, String utenteDestinatario,
            Map<String, Object> dettagli) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, role_code, target_user, "
                    + "details) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)", UUID.randomUUID(), ctx.tenantId(),
                    ctx.attore().id(), ctx.origine(), azione, ruolo, utenteDestinatario,
                    json.writeValueAsString(dettagli));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
        if (ctx.registro() != null && !dettagli.containsKey("emergency")) {
            Map<String, Object> registro = new LinkedHashMap<>(dettagli);
            registro.put("role", ruolo);
            if (utenteDestinatario != null) {
                registro.put("userId", utenteDestinatario);
            }
            ctx.registro().accept(azione, registro);
        }
    }

    /** Le assegnazioni dell'azienda compaiono anche nel registro delle operazioni sugli utenti (ADR 0027), senza nomi. */
    private void auditUtenti(Contesto ctx, String azione, Map<String, Object> dettagli) {
        if (ctx.piattaforma()) {
            return; // la console ha il proprio registro (platform_audit)
        }
        try {
            jdbc.update("INSERT INTO audit_utenti (id, tenant_id, actor_id, action, details) "
                    + "VALUES (?, ?, ?, ?, ?::jsonb)", UUID.randomUUID(), ctx.tenantId(), ctx.attore().id(), azione,
                    json.writeValueAsString(dettagli));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
