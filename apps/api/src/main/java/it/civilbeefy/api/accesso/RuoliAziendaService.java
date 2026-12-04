package it.civilbeefy.api.accesso;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Predisposizione dei ruoli di un'azienda (ADR 0035, voce 2.2): il ruolo di sistema e i modelli standard
 * copiati in {@code tenant_roles}. Nessun altro codice legge ancora queste tabelle: i permessi effettivi
 * continuano a venire dal token (voci 2.3 e successive).
 *
 * <p>Il chiamante fissa il contesto: quello dell'azienda ({@code ContestoTenant}) oppure il worker
 * {@code platform-admin}, perché la RLS lo richiede.
 */
@Service
public class RuoliAziendaService {

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final CatalogoPermessi catalogo;
    private final PermessiEffettiviService permessiEffettivi;

    public RuoliAziendaService(JdbcTemplate jdbc, TransactionTemplate tx, ObjectMapper json,
            CatalogoPermessi catalogo, PermessiEffettiviService permessiEffettivi) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.catalogo = catalogo;
        this.permessiEffettivi = permessiEffettivi;
    }

    /**
     * Aggiunge all'azienda i ruoli che le mancano (di sistema e standard). Idempotente e solo additiva (una sola lettura se c'è già tutto; l'INSERT conserva ON CONFLICT per le partenze concorrenti): non
     * tocca i ruoli già presenti, anche se personalizzati. Restituisce i codici dei ruoli creati.
     */
    public List<String> assicuraRuoli(UUID tenantId) {
        List<String> creati = tx.execute(status -> {
            List<String> nuovi = new ArrayList<>();
            Set<String> presenti = new HashSet<>(jdbc.queryForList(
                    "SELECT code FROM tenant_roles WHERE tenant_id = ?", String.class, tenantId));
            if (!presenti.contains(ModelliRuolo.CODICE_SISTEMA) && inserisciRuolo(tenantId, ModelliRuolo.CODICE_SISTEMA, ModelliRuolo.ETICHETTA_SISTEMA, "system",
                    null, null, "all") != null) {
                nuovi.add(ModelliRuolo.CODICE_SISTEMA);
            }
            for (ModelloRuolo m : ModelliRuolo.STANDARD) {
                if (presenti.contains(m.codice())) {
                    continue;
                }
                UUID id = inserisciRuolo(tenantId, m.codice(), m.etichetta(), "standard", m.codice(), m.versione(),
                        m.ambito());
                if (id == null) {
                    continue;
                }
                nuovi.add(m.codice());
                for (String permesso : m.permessi()) {
                    jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) "
                            + "VALUES (?, ?, ?)", tenantId, id, permesso);
                }
            }
            if (!nuovi.isEmpty()) {
                registra(tenantId, nuovi);
            }
            return nuovi;
        });
        return creati == null ? List.of() : creati;
    }

    /** Inserisce il ruolo se manca; restituisce l'id, o {@code null} se esisteva già. */
    private UUID inserisciRuolo(UUID tenantId, String codice, String etichetta, String tipo, String modello,
            Integer versione, String ambito) {
        UUID id = UUID.randomUUID();
        int righe = jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind, template_code, "
                + "template_version, data_scope) VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                + "ON CONFLICT (tenant_id, code) DO NOTHING",
                id, tenantId, codice, etichetta, tipo, modello, versione, ambito);
        return righe == 0 ? null : id;
    }

    private void registra(UUID tenantId, List<String> codici) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, details) "
                    + "VALUES (?, ?, 'system', 'system', 'bootstrap', ?::jsonb)", UUID.randomUUID(), tenantId,
                    json.writeValueAsString(Map.of("created", codici)));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private record RuoloDb(UUID id, String tipo) {
    }

    /**
     * Allinea al database i ruoli personalizzati e le assegnazioni letti dal provider di identità (ADR 0035,
     * voce 2.4). Con {@code applica = false} è un'anteprima: calcola il rapporto senza scrivere nulla.
     *
     * <p>Solo additivo e idempotente: crea i ruoli personalizzati mancanti, riallinea i permessi di quelli già
     * presenti, aggiunge le assegnazioni mancanti; non cancella mai nulla (le assegnazioni che il provider non
     * ha più sono solo contate) e non modifica il provider. Un ruolo personalizzato il cui nome coincide con un
     * ruolo standard o di sistema è un conflitto: si segnala e non si importa, né esso né le sue assegnazioni.
     * Il chiamante fissa il contesto {@code platform-admin}.
     *
     * <p>Appena l'azienda modifica ruoli o assegnazioni con la propria API (voce 2.5: una riga di
     * {@code audit_ruoli} con origine {@code tenant_admin}, o della console: {@code platform_admin}) il database prevale sul provider: il backfill si
     * limita ai ruoli che nel database non esistono ancora (e alle loro assegnazioni), non riallinea né i permessi
     * dei ruoli esistenti né le loro assegnazioni, e non ricrea i ruoli che l'azienda ha eliminato. Così non
     * annulla mai le modifiche fatte nel database ({@link RapportoBackfill#limitatoAiNuovi()}).
     */
    public RapportoBackfill allinea(UUID tenantId, List<RuoloDaProvider> daProvider,
            List<AssegnazioneDaProvider> assegnazioni, boolean applica, String attore) {
        RapportoBackfill rapporto = tx.execute(status -> calcolaEApplica(tenantId, daProvider, assegnazioni,
                applica, attore));
        if (applica && rapporto.haModifiche()) {
            permessiEffettivi.espelliAzienda(tenantId);
        }
        return rapporto;
    }

    private RapportoBackfill calcolaEApplica(UUID tenantId, List<RuoloDaProvider> daProvider,
            List<AssegnazioneDaProvider> assegnazioni, boolean applica, String attore) {
        // Codici dei ruoli che questa esecuzione crea (in anteprima: creerebbe): i ruoli predisposti mancanti
        // e quelli personalizzati nuovi. Servono a limitare il backfill quando l'azienda ha già scritto.
        Set<String> creatiOra = new HashSet<>();
        if (applica) {
            // Stesso blocco di riga delle altre scritture sui ruoli: non si sovrascrive una modifica concorrente.
            jdbc.queryForList("SELECT id FROM tenants WHERE id = ? FOR UPDATE", UUID.class, tenantId);
            creatiOra.addAll(assicuraRuoli(tenantId));
        }
        Map<String, RuoloDb> ruoliDb = new HashMap<>();
        jdbc.query("SELECT id, code, kind FROM tenant_roles WHERE tenant_id = ?", rs -> {
            ruoliDb.put(rs.getString("code"), new RuoloDb(UUID.fromString(rs.getString("id")), rs.getString("kind")));
        }, tenantId);
        Map<UUID, Set<String>> permessiDb = new HashMap<>();
        jdbc.query("SELECT role_id, permission_code FROM tenant_role_permissions WHERE tenant_id = ?", rs -> {
            permessiDb.computeIfAbsent(UUID.fromString(rs.getString("role_id")), k -> new HashSet<>())
                    .add(rs.getString("permission_code"));
        }, tenantId);

        // Il database prevale appena l'azienda (voce 2.5) o la console (voce 2.6) hanno scritto sui ruoli. Le righe
        // 'bootstrap' sono quelle del backfill stesso (anche con origine platform_admin): non contano.
        boolean limitato = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM audit_ruoli WHERE tenant_id = ? AND source IN ('tenant_admin', 'platform_admin') AND action <> 'bootstrap')",
                Boolean.class, tenantId));
        Set<String> eliminatiDallAzienda = limitato ? new HashSet<>(jdbc.queryForList(
                "SELECT DISTINCT role_code FROM audit_ruoli WHERE tenant_id = ? AND source IN ('tenant_admin', 'platform_admin') "
                        + "AND action = 'role.delete' AND role_code IS NOT NULL", String.class, tenantId))
                : Set.of();
        if (!applica) {
            java.util.stream.Stream.concat(java.util.stream.Stream.of(ModelliRuolo.CODICE_SISTEMA),
                    ModelliRuolo.STANDARD.stream().map(ModelloRuolo::codice))
                    .filter(c -> !ruoliDb.containsKey(c)).forEach(creatiOra::add);
        }
        int nuovi = 0;
        int aggiornati = 0;
        int invariati = 0;
        List<String> conflitti = new ArrayList<>();
        List<String> sconosciuti = new ArrayList<>();
        Set<String> inConflitto = new HashSet<>();
        // Ruoli personalizzati che in anteprima esisterebbero dopo l'applicazione (senza id).
        Set<String> daCreare = new HashSet<>();

        for (RuoloDaProvider ruolo : daProvider) {
            Set<String> permessi = new LinkedHashSet<>();
            for (String codice : ruolo.permessi()) {
                if (catalogo.contiene(codice)) {
                    permessi.add(codice);
                } else {
                    sconosciuti.add(ruolo.codice() + ":" + codice);
                }
            }
            RuoloDb esistente = ruoliDb.get(ruolo.codice());
            String predisposto = tipoPredisposto(ruolo.codice());
            if (esistente == null && predisposto != null) {
                // Ruolo di sistema o standard non ancora creato nell'azienda (si crea con assicuraRuoli): il nome è già preso.
                esistente = new RuoloDb(null, predisposto);
            }
            if (esistente == null && eliminatiDallAzienda.contains(ruolo.codice())) {
                conflitti.add(ruolo.codice() + ": eliminato dal database, non si ricrea");
                inConflitto.add(ruolo.codice());
            } else if (esistente == null) {
                nuovi++;
                creatiOra.add(ruolo.codice());
                if (applica) {
                    UUID id = inserisciRuolo(tenantId, ruolo.codice(), ruolo.codice(), "custom", null, null, "all");
                    if (id == null) {
                        // Inserito nel frattempo da un'altra richiesta: si usa quello esistente.
                        id = jdbc.queryForObject("SELECT id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                                UUID.class, tenantId, ruolo.codice());
                    }
                    UUID idRuolo = id;
                    permessi.forEach(p -> inserisciPermesso(tenantId, idRuolo, p));
                    ruoliDb.put(ruolo.codice(), new RuoloDb(idRuolo, "custom"));
                    permessiDb.put(idRuolo, new HashSet<>(permessi));
                } else {
                    daCreare.add(ruolo.codice());
                }
            } else if (!"custom".equals(esistente.tipo())) {
                conflitti.add(ruolo.codice() + ": il codice è già di un ruolo " + esistente.tipo());
                inConflitto.add(ruolo.codice());
            } else {
                Set<String> attuali = permessiDb.getOrDefault(esistente.id(), Set.of());
                if (limitato || attuali.equals(permessi)) {
                    invariati++;
                } else {
                    aggiornati++;
                    if (applica) {
                        for (String p : attuali) {
                            if (!permessi.contains(p)) {
                                jdbc.update("DELETE FROM tenant_role_permissions WHERE role_id = ? AND "
                                        + "permission_code = ?", esistente.id(), p);
                            }
                        }
                        for (String p : permessi) {
                            if (!attuali.contains(p)) {
                                inserisciPermesso(tenantId, esistente.id(), p);
                            }
                        }
                        jdbc.update("UPDATE tenant_roles SET version = version + 1, updated_at = now(), "
                                + "updated_by = ? WHERE id = ?", attore, esistente.id());
                    }
                }
            }
        }

        Set<String> esistenti = new HashSet<>();
        jdbc.query("SELECT user_id, role_id FROM user_roles WHERE tenant_id = ?", rs -> {
            esistenti.add(rs.getString("user_id") + "|" + rs.getString("role_id"));
        }, tenantId);
        Set<String> risolte = new HashSet<>();
        Set<String> mancanti = new LinkedHashSet<>();
        int assegnazioniNuove = 0;
        int assegnazioniInvariate = 0;
        for (AssegnazioneDaProvider a : assegnazioni) {
            List<String> codici = new ArrayList<>(a.ruoliBase());
            for (String nome : a.ruoliPersonalizzati()) {
                if (!inConflitto.contains(nome)) {
                    codici.add(nome);
                }
            }
            for (String codice : codici) {
                RuoloDb ruolo = ruoliDb.get(codice);
                // In anteprima i ruoli di sistema e standard mancanti nell'azienda sono creati dall'applicazione.
                boolean daCreareInAnteprima = ruolo == null && (daCreare.contains(codice)
                        || (!applica && tipoPredisposto(codice) != null));
                if (ruolo == null && !daCreareInAnteprima) {
                    mancanti.add(codice);
                    continue;
                }
                if (daCreareInAnteprima) {
                    assegnazioniNuove++;
                    continue;
                }
                String chiave = a.utente() + "|" + ruolo.id();
                risolte.add(chiave);
                if (esistenti.contains(chiave)) {
                    assegnazioniInvariate++;
                } else if (limitato && !creatiOra.contains(codice)) {
                    // Un ruolo già nel database: l'azienda può averlo tolto di proposito, non si rimette.
                    continue;
                } else {
                    assegnazioniNuove++;
                    if (applica) {
                        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_by) "
                                + "VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", tenantId, a.utente(), ruolo.id(),
                                attore);
                    }
                }
            }
        }
        Set<String> soloDatabase = new HashSet<>(esistenti);
        soloDatabase.removeAll(risolte);

        RapportoBackfill rapporto = new RapportoBackfill(tenantId, applica, nuovi, aggiornati, invariati,
                assegnazioniNuove, assegnazioniInvariate, soloDatabase.size(), List.copyOf(conflitti),
                List.copyOf(sconosciuti), List.copyOf(mancanti), limitato);
        if (applica && rapporto.haModifiche()) {
            registraBackfill(tenantId, attore, rapporto);
        }
        return rapporto;
    }

    /** {@code system} o {@code standard} se il codice è del ruolo di sistema o di un modello, altrimenti {@code null}. */
    private static String tipoPredisposto(String codice) {
        if (ModelliRuolo.CODICE_SISTEMA.equals(codice)) {
            return "system";
        }
        return ModelliRuolo.STANDARD.stream().anyMatch(m -> m.codice().equals(codice)) ? "standard" : null;
    }

    private void inserisciPermesso(UUID tenantId, UUID ruolo, String codice) {
        jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) VALUES (?, ?, ?) "
                + "ON CONFLICT DO NOTHING", tenantId, ruolo, codice);
    }

    private void registraBackfill(UUID tenantId, String attore, RapportoBackfill r) {
        try {
            jdbc.update("INSERT INTO audit_ruoli (id, tenant_id, actor, source, action, details) "
                    + "VALUES (?, ?, ?, 'platform_admin', 'bootstrap', ?::jsonb)", UUID.randomUUID(), tenantId,
                    attore, json.writeValueAsString(Map.of("origine", "backfill", "ruoliNuovi", r.ruoliNuovi(),
                            "ruoliAggiornati", r.ruoliAggiornati(), "assegnazioniNuove", r.assegnazioniNuove())));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
