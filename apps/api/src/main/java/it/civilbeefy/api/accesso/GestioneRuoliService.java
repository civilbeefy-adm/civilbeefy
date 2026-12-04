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
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.AssegnazioneDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.NuovoRuoloInput;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.PermessoConcedibileDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloDto;
import it.civilbeefy.api.accesso.GestioneRuoliDtos.RuoloInput;
import it.civilbeefy.api.licenze.AbilitazioniService;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ruoli e assegnazioni gestiti dall'amministratore dell'azienda (ADR 0035, sezioni 6 e 9, voce 2.5).
 *
 * <p>Regole, tutte verificate qui e non nel frontend:
 * <ul>
 *   <li>L'azienda è sempre quella del token ({@link ContestoTenant}); nessun metodo riceve un id di azienda.</li>
 *   <li>Ogni scrittura è una sola transazione che prende il blocco di riga sull'azienda
 *       ({@code SELECT … FOR UPDATE}): le scritture della stessa azienda si serializzano anche tra istanze,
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

    private static final Pattern UTENTE = Pattern.compile("[A-Za-z0-9._:@-]{1,128}");

    /** Chi agisce: il {@code sub} e le autorità con cui ha superato {@code @PreAuthorize}. */
    public record Attore(String id, Collection<String> autorita) {
    }

    private record RuoloDb(UUID id, String codice, String etichetta, String tipo, boolean personalizzato,
            String ambito, long versione, String modello, Integer versioneModello) {
    }

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final CatalogoPermessi catalogo;
    private final AbilitazioniService abilitazioni;
    private final PermessiEffettiviService permessiEffettivi;
    private final VerificaUtentiAzienda utenti;

    public GestioneRuoliService(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
            CatalogoPermessi catalogo, AbilitazioniService abilitazioni, PermessiEffettiviService permessiEffettivi,
            VerificaUtentiAzienda utenti) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.catalogo = catalogo;
        this.abilitazioni = abilitazioni;
        this.permessiEffettivi = permessiEffettivi;
        this.utenti = utenti;
    }

    // ---------------------------------------------------------------- letture

    public List<RuoloDto> elenca() {
        UUID tenantId = ContestoTenant.require();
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
        Set<String> funzioni = funzioniDelPiano();
        Set<String> posseduti = tx.execute(status -> permessiDi(tenantId, attore));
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
        UUID tenantId = ContestoTenant.require();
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
        UUID tenantId = ContestoTenant.require();
        Set<String> richiesti = espandi(input.permissions());
        Set<String> funzioni = funzioniDelPiano();
        RuoloDto creato = tx.execute(status -> {
            bloccaAzienda(tenantId);
            if (trova(tenantId, input.code()) != null || riservato(input.code())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Esiste già un ruolo con questo codice");
            }
            verificaConcessione(richiesti, permessiDi(tenantId, attore), funzioni);
            UUID id = UUID.randomUUID();
            String ambito = input.dataScope() == null ? "all" : input.dataScope();
            jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind, data_scope, created_by, "
                    + "updated_by) VALUES (?, ?, ?, ?, 'custom', ?, ?, ?)", id, tenantId, input.code(),
                    input.label().trim(), ambito, attore.id(), attore.id());
            richiesti.forEach(p -> jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, "
                    + "permission_code) VALUES (?, ?, ?)", tenantId, id, p));
            audit(tenantId, attore, "role.create", input.code(), null,
                    Map.of("added", new TreeSet<>(richiesti), "dataScope", ambito));
            return dto(trova(tenantId, input.code()), permessiPerRuolo(tenantId), 0);
        });
        // Nessuno ha ancora il ruolo: non c'è nulla da espellere dalla cache.
        return creato;
    }

    public RuoloDto modifica(String codice, RuoloInput input, Attore attore) {
        UUID tenantId = ContestoTenant.require();
        Set<String> richiesti = espandi(input.permissions());
        Set<String> funzioni = funzioniDelPiano();
        boolean[] cambiato = {false};
        RuoloDto risultato = tx.execute(status -> {
            bloccaAzienda(tenantId);
            RuoloDb ruolo = trovaOppure404(tenantId, codice);
            if ("system".equals(ruolo.tipo())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Il ruolo di sistema non si modifica");
            }
            if (input.version() != null && input.version() != ruolo.versione()) {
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
            verificaConcessione(aggiunti, permessiDi(tenantId, attore), funzioni);
            String etichetta = input.label().trim();
            String ambito = input.dataScope() == null ? ruolo.ambito() : input.dataScope();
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
                    + "WHERE tenant_id = ? AND id = ?", etichetta, ambito, attore.id(), tenantId, ruolo.id());
            Map<String, Object> dettagli = new LinkedHashMap<>();
            dettagli.put("added", aggiunti);
            dettagli.put("removed", tolti);
            dettagli.put("labelChanged", etichettaCambiata);
            dettagli.put("dataScopeChanged", ambitoCambiato);
            if (ruolo.versioneModello() != null) {
                dettagli.put("templateVersion", ruolo.versioneModello());
            }
            audit(tenantId, attore, "role.update", codice, null, dettagli);
            cambiato[0] = true;
            return dto(trovaOppure404(tenantId, codice), permessiPerRuolo(tenantId),
                    utentiDel(tenantId, ruolo.id()));
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliAzienda(tenantId);
        }
        return risultato;
    }

    /** Elimina un ruolo personalizzato non assegnato. Idempotente: un ruolo che non c'è più non è un errore. */
    public void elimina(String codice, Attore attore) {
        UUID tenantId = ContestoTenant.require();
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
            audit(tenantId, attore, "role.delete", codice, null, Map.of("removed", new TreeSet<>(permessi)));
            eliminato[0] = true;
        });
        if (eliminato[0]) {
            permessiEffettivi.espelliAzienda(tenantId);
        }
    }

    // ---------------------------------------------------------------- assegnazioni

    /** Assegna il ruolo all'utente. Idempotente: se l'utente lo ha già non si scrive nulla. */
    public void assegna(String codice, String utente, Attore attore) {
        UUID tenantId = ContestoTenant.require();
        validaUtente(utente);
        // Fuori dalla transazione e dal blocco: è una chiamata al provider. Un utente che non c'è (o è di un'altra
        // azienda) non riceve ruoli: contare come titolare un identificativo inventato aggirerebbe «almeno un titolare».
        if (!utenti.esiste(tenantId, utente)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Utente non trovato");
        }
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(tenantId);
            RuoloDb ruolo = trovaOppure404(tenantId, codice);
            Set<String> posseduti = permessiDi(tenantId, attore);
            if ("system".equals(ruolo.tipo())) {
                richiediTitolare(tenantId, attore);
            } else {
                Set<String> daConcedere = permessiPerRuolo(tenantId).getOrDefault(ruolo.id(), Set.of());
                verificaConcessione(daConcedere, posseduti, null);
            }
            int righe = jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_by) "
                    + "VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", tenantId, utente, ruolo.id(), attore.id());
            if (righe == 0) {
                return;
            }
            audit(tenantId, attore, "role.assign", codice, utente, Map.of());
            auditUtenti(tenantId, attore, "user.role", Map.of("userId", utente, "role", codice, "assigned", true));
            cambiato[0] = true;
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliUtente(tenantId, utente);
        }
    }

    /** Toglie il ruolo all'utente. Idempotente. L'ultimo titolare del ruolo di sistema non può perderlo. */
    public void togli(String codice, String utente, Attore attore) {
        UUID tenantId = ContestoTenant.require();
        validaUtente(utente);
        boolean[] cambiato = {false};
        tx.executeWithoutResult(status -> {
            bloccaAzienda(tenantId);
            RuoloDb ruolo = trova(tenantId, codice);
            if (ruolo == null) {
                return;
            }
            if ("system".equals(ruolo.tipo())) {
                richiediTitolare(tenantId, attore);
                Boolean ce = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM user_roles WHERE tenant_id = ? "
                        + "AND role_id = ? AND user_id = ?)", Boolean.class, tenantId, ruolo.id(), utente);
                if (Boolean.TRUE.equals(ce) && utentiDel(tenantId, ruolo.id()) <= 1) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Deve restare almeno un titolare del ruolo di sistema");
                }
            }
            int righe = jdbc.update("DELETE FROM user_roles WHERE tenant_id = ? AND role_id = ? AND user_id = ?",
                    tenantId, ruolo.id(), utente);
            if (righe == 0) {
                return;
            }
            audit(tenantId, attore, "role.unassign", codice, utente, Map.of());
            auditUtenti(tenantId, attore, "user.role", Map.of("userId", utente, "role", codice, "assigned", false));
            cambiato[0] = true;
        });
        if (cambiato[0]) {
            permessiEffettivi.espelliUtente(tenantId, utente);
        }
    }

    // ---------------------------------------------------------------- interni

    private void bloccaAzienda(UUID tenantId) {
        List<UUID> righe = jdbc.queryForList("SELECT id FROM tenants WHERE id = ? FOR UPDATE", UUID.class, tenantId);
        if (righe.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Azienda non trovata");
        }
    }

    private Set<String> funzioniDelPiano() {
        return abilitazioni.current().features();
    }

    /** Chi agisce ha tutto il catalogo se è titolare del ruolo di sistema, altrimenti i permessi delle sue autorità. */
    private Set<String> permessiDi(UUID tenantId, Attore attore) {
        if (eTitolare(tenantId, attore.id())) {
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

    private void richiediTitolare(UUID tenantId, Attore attore) {
        if (!eTitolare(tenantId, attore.id())) {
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
        return ModelliRuolo.CODICE_SISTEMA.equals(codice)
                || ModelliRuolo.STANDARD.stream().anyMatch(m -> m.codice().equals(codice));
    }

    private static void validaUtente(String utente) {
        if (utente == null || !UTENTE.matcher(utente).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Identificativo utente non valido");
        }
    }

    private List<RuoloDb> ruoli(UUID tenantId) {
        return jdbc.query("SELECT id, code, label, kind, customized, data_scope, version, template_code, "
                + "template_version FROM tenant_roles WHERE tenant_id = ?", (rs, i) -> new RuoloDb(
                        UUID.fromString(rs.getString("id")), rs.getString("code"), rs.getString("label"),
                        rs.getString("kind"), rs.getBoolean("customized"), rs.getString("data_scope"),
                        rs.getLong("version"), rs.getString("template_code"),
                        (Integer) rs.getObject("template_version")), tenantId);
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
        return new RuoloDto(r.codice(), r.etichetta(), r.tipo(), r.personalizzato(), r.ambito(), r.versione(),
                r.modello(), r.versioneModello(), codici, utenti);
    }

    private void audit(UUID tenantId, Attore attore, String azione, String ruolo, String utenteDestinatario,
            Map<String, Object> dettagli) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, role_code, target_user, "
                    + "details) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)", UUID.randomUUID(), tenantId, attore.id(),
                    ORIGINE, azione, ruolo, utenteDestinatario, json.writeValueAsString(dettagli));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Le assegnazioni compaiono anche nel registro delle operazioni sugli utenti (ADR 0027), senza nomi. */
    private void auditUtenti(UUID tenantId, Attore attore, String azione, Map<String, Object> dettagli) {
        try {
            jdbc.update("INSERT INTO audit_utenti (id, tenant_id, actor_id, action, details) "
                    + "VALUES (?, ?, ?, ?, ?::jsonb)", UUID.randomUUID(), tenantId, attore.id(), azione,
                    json.writeValueAsString(dettagli));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
