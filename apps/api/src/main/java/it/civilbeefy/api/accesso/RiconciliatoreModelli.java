package it.civilbeefy.api.accesso;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.tenant.ContestoWorker;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Riconciliatore dei modelli di ruolo (ADR 0035, sezione 5 e voce 2.8). Politica prudente, fail-closed:
 * <ul>
 *   <li>un ruolo standard <b>non personalizzato</b> segue il modello: permessi, ambito ed etichetta della nuova
 *       versione, con una riga {@code template.upgrade} e la cache dei permessi espulsa dopo il commit;</li>
 *   <li>un ruolo standard <b>personalizzato</b> non si modifica mai: si registra {@code template.flagged} una sola
 *       volta per versione del modello, e l'amministratore dell'azienda decide (applica o ignora);</li>
 *   <li>un permesso <b>nuovo</b> del catalogo non entra da solo in nessun ruolo; uno <b>tolto</b> dal catalogo
 *       si cancella dalle righe dei ruoli (la lettura lo ignorava già);</li>
 *   <li>un modello <b>nuovo</b> arriva a tutte le aziende con {@link RuoliAziendaService#assicuraRuoli}.</li>
 * </ul>
 * Lavora per tutte le aziende con il worker dedicato {@value #WORKER} (policy RLS solo su {@code tenant_roles},
 * {@code tenant_role_permissions} e {@code audit_ruoli}; mai su {@code user_roles}), mai disattivando la RLS.
 * Idempotente: una seconda esecuzione non scrive nulla. Il rapporto contiene solo codici e conteggi.
 */
@Service
public class RiconciliatoreModelli {

    public static final String WORKER = "riconciliatore-ruoli";

    private static final Logger log = LoggerFactory.getLogger(RiconciliatoreModelli.class);

    /**
     * Esito (o anteprima) per un'azienda.
     *
     * @param ruoliAggiunti      ruoli di modelli nuovi (o che mancavano) creati in azienda
     * @param ruoliAggiornati    ruoli non personalizzati portati alla nuova versione del modello
     * @param ruoliSegnalati     ruoli personalizzati con un nuovo modello da valutare (segnalazione nuova)
     * @param permessiRimossi    righe di permessi non più nel catalogo cancellate dai ruoli
     * @param errore             solo per {@code tutte}: messaggio generico se l'azienda non si è potuta elaborare
     */
    public record Rapporto(UUID tenantId, boolean applicato, List<String> ruoliAggiunti,
            List<String> ruoliAggiornati, List<String> ruoliSegnalati, int permessiRimossi, String errore) {

        public boolean haModifiche() {
            return !ruoliAggiunti.isEmpty() || !ruoliAggiornati.isEmpty() || !ruoliSegnalati.isEmpty()
                    || permessiRimossi > 0;
        }
    }

    private record RuoloDb(UUID id, String codice, String etichetta, String ambito, boolean personalizzato,
            long versione, String modello, int versioneModello, Integer segnalata) {
    }

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final CatalogoPermessi catalogo;
    private final RuoliAziendaService ruoli;
    private final PermessiEffettiviService permessiEffettivi;

    public RiconciliatoreModelli(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
            CatalogoPermessi catalogo, RuoliAziendaService ruoli, PermessiEffettiviService permessiEffettivi) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.catalogo = catalogo;
        this.ruoli = ruoli;
        this.permessiEffettivi = permessiEffettivi;
    }

    /** Anteprima o applicazione per una sola azienda, con il worker dedicato. */
    public Rapporto azienda(UUID tenantId, boolean applica) {
        Rapporto rapporto = ContestoWorker.callAs(WORKER, () -> tx.execute(status -> riconcilia(tenantId, applica)));
        if (applica && !rapporto.ruoliAggiornati().isEmpty()) {
            // Dopo il commit: una lettura concorrente non rimette in cache i permessi vecchi.
            permessiEffettivi.espelliAzienda(tenantId);
        }
        return rapporto;
    }

    /** Per tutte le aziende; l'errore di una non ferma le altre. */
    public List<Rapporto> tutte(boolean applica) {
        List<UUID> aziende = ContestoWorker.callAs("platform-admin",
                () -> jdbc.queryForList("SELECT id FROM tenants ORDER BY created_at", UUID.class));
        List<Rapporto> risultati = new ArrayList<>();
        for (UUID id : aziende) {
            try {
                risultati.add(azienda(id, applica));
            } catch (RuntimeException e) {
                log.error("Riconciliazione dei modelli non riuscita per l'azienda {}", id, e);
                risultati.add(new Rapporto(id, applica, List.of(), List.of(), List.of(), 0, "Errore imprevisto"));
            }
        }
        return risultati;
    }

    private Rapporto riconcilia(UUID tenantId, boolean applica) {
        List<String> aggiunti = new ArrayList<>();
        if (applica) {
            aggiunti.addAll(ruoli.assicuraRuoli(tenantId));
        } else {
            Set<String> presenti = Set.copyOf(jdbc.queryForList("SELECT code FROM tenant_roles WHERE tenant_id = ?",
                    String.class, tenantId));
            if (!presenti.contains(ModelliRuolo.CODICE_SISTEMA)) {
                aggiunti.add(ModelliRuolo.CODICE_SISTEMA);
            }
            ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice).filter(c -> !presenti.contains(c))
                    .forEach(aggiunti::add);
        }
        if (applica) {
            // Stesso blocco delle scritture dell'azienda sui ruoli (GestioneRuoliService.bloccaAzienda).
            jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", rs -> {
            }, "ruoli:" + tenantId);
        }
        String blocco = applica ? " FOR UPDATE" : "";
        List<RuoloDb> standard = jdbc.query("SELECT id, code, label, data_scope, customized, version, template_code, "
                + "template_version, flagged_template_version FROM tenant_roles "
                + "WHERE tenant_id = ? AND kind = 'standard'" + blocco, (rs, i) -> new RuoloDb(
                        UUID.fromString(rs.getString("id")), rs.getString("code"), rs.getString("label"),
                        rs.getString("data_scope"), rs.getBoolean("customized"), rs.getLong("version"),
                        rs.getString("template_code"), rs.getInt("template_version"),
                        (Integer) rs.getObject("flagged_template_version")), tenantId);
        Map<UUID, Set<String>> permessi = new HashMap<>();
        jdbc.query("SELECT role_id, permission_code FROM tenant_role_permissions WHERE tenant_id = ?", rs -> {
            permessi.computeIfAbsent(UUID.fromString(rs.getString("role_id")), k -> new TreeSet<>())
                    .add(rs.getString("permission_code"));
        }, tenantId);

        // Prima la pulizia del catalogo: gli aggiornamenti lavorano poi su permessi già puliti (niente doppi conteggi).
        int rimossi = puliziaCatalogo(tenantId, permessi, applica);

        List<String> aggiornati = new ArrayList<>();
        List<String> segnalati = new ArrayList<>();
        for (RuoloDb ruolo : standard) {
            ModelloRuolo modello = ModelliRuolo.trova(ruolo.modello()).orElse(null);
            if (modello == null || ruolo.versioneModello() >= modello.versione()) {
                continue; // modello tolto dal codice, oppure ruolo già alla versione corrente
            }
            Set<String> attuali = permessi.getOrDefault(ruolo.id(), Set.of());
            // I permessi del modello con quelli implicati, come sono salvati nei ruoli dell'azienda.
            Set<String> permessiModello = catalogo.conImplicati(modello.permessi());
            Set<String> daAggiungere = differenza(permessiModello, attuali);
            Set<String> daTogliere = differenza(attuali, permessiModello);
            if (!ruolo.personalizzato()) {
                aggiornati.add(ruolo.codice());
                if (applica) {
                    aggiorna(tenantId, ruolo, modello, daAggiungere, daTogliere);
                }
            } else if ((!daAggiungere.isEmpty() || !daTogliere.isEmpty() || !modello.ambito().equals(ruolo.ambito()))
                    && (ruolo.segnalata() == null || ruolo.segnalata() < modello.versione())) {
                segnalati.add(ruolo.codice());
                if (applica) {
                    jdbc.update("UPDATE tenant_roles SET flagged_template_version = ? WHERE tenant_id = ? AND id = ?",
                            modello.versione(), tenantId, ruolo.id());
                    audit(tenantId, "template.flagged", ruolo.codice(), Map.of("fromVersion", ruolo.versioneModello(),
                            "toVersion", modello.versione(), "added", daAggiungere, "removed", daTogliere));
                }
            }
        }

        return new Rapporto(tenantId, applica, List.copyOf(aggiunti), List.copyOf(aggiornati), List.copyOf(segnalati),
                rimossi, null);
    }

    private void aggiorna(UUID tenantId, RuoloDb ruolo, ModelloRuolo modello, Set<String> daAggiungere,
            Set<String> daTogliere) {
        daTogliere.forEach(p -> jdbc.update("DELETE FROM tenant_role_permissions WHERE tenant_id = ? AND role_id = ? "
                + "AND permission_code = ?", tenantId, ruolo.id(), p));
        daAggiungere.forEach(p -> jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, "
                + "permission_code) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", tenantId, ruolo.id(), p));
        jdbc.update("UPDATE tenant_roles SET template_version = ?, label = ?, data_scope = ?, version = version + 1, "
                + "updated_at = now(), updated_by = 'system' WHERE tenant_id = ? AND id = ?", modello.versione(),
                modello.etichetta(), modello.ambito(), tenantId, ruolo.id());
        audit(tenantId, "template.upgrade", ruolo.codice(), Map.of("fromVersion", ruolo.versioneModello(),
                "toVersion", modello.versione(), "added", daAggiungere, "removed", daTogliere));
    }

    /** Cancella dai ruoli i permessi che il catalogo non conosce più; restituisce quante righe (o, in anteprima, quante). */
    private int puliziaCatalogo(UUID tenantId, Map<UUID, Set<String>> permessi, boolean applica) {
        int totale = 0;
        Map<String, Set<String>> perRuolo = new HashMap<>();
        for (var voce : permessi.entrySet()) {
            Set<String> obsoleti = new TreeSet<>();
            voce.getValue().stream().filter(c -> !catalogo.contiene(c)).forEach(obsoleti::add);
            if (!obsoleti.isEmpty()) {
                perRuolo.put(voce.getKey().toString(), obsoleti);
                totale += obsoleti.size();
                voce.getValue().removeAll(obsoleti);
                if (applica) {
                    obsoleti.forEach(c -> jdbc.update("DELETE FROM tenant_role_permissions WHERE tenant_id = ? "
                            + "AND role_id = ? AND permission_code = ?", tenantId, voce.getKey(), c));
                }
            }
        }
        if (applica && totale > 0) {
            // Solo i codici dei permessi e il conteggio dei ruoli, mai altro.
            Set<String> codici = new TreeSet<>();
            perRuolo.values().forEach(codici::addAll);
            audit(tenantId, "catalog.cleanup", null, Map.of("removed", codici, "roles", perRuolo.size()));
        }
        return totale;
    }

    private static Set<String> differenza(Set<String> a, Set<String> b) {
        Set<String> r = new TreeSet<>(a);
        r.removeAll(b);
        return r;
    }

    private void audit(UUID tenantId, String azione, String ruolo, Map<String, Object> dettagli) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, role_code, details) "
                    + "VALUES (?, ?, 'system', 'system', ?, ?, ?::jsonb)", UUID.randomUUID(), tenantId, azione,
                    ruolo, json.writeValueAsString(dettagli));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
