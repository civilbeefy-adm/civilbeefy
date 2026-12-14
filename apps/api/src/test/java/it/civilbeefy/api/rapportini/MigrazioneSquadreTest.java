package it.civilbeefy.api.rapportini;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * V33: i dati esistenti passano dall'id del caposquadra a quello della squadra (voce 1.12o). La migrazione gira
 * una volta sola su un database vuoto: qui se ne esegue di nuovo la parte sui dati, su righe preparate ad arte.
 */
@AutoConfigureMockMvc
class MigrazioneSquadreTest extends TestIntegrazioneBase {

    @Autowired
    MockMvc mvc;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    RuoliAziendaService ruoli;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;
    UUID sito;
    UUID altroSito;
    UUID capo;
    UUID capoSenzaSquadra;
    UUID squadra;
    UUID rapportino;
    UUID compito;

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, 'u-admin', id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                    t));
        }
        sito = cantiere(tenantA);
        altroSito = cantiere(tenantA);
        capo = capo(tenantA, "Verdi");
        capoSenzaSquadra = capo(tenantA, "Bianchi");
        squadra = UUID.randomUUID();
        mvc.perform(put("/api/squads/" + squadra).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"siteId\":\"%s\",\"name\":\"Squadra Verdi\",\"leaderId\":\"%s\",\"active\":true}"
                        .formatted(sito, capo))).andExpect(status().isOk());

        rapportino = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("INSERT INTO daily_reports (id, tenant_id, site_id, report_date, status, snapshot) "
                            + "VALUES (?, ?, ?, '2026-12-10', 'closed', CAST(? AS jsonb))",
                    rapportino, tenantA, sito, """
                            [{"kind":"team","key":"%s","label":"Squadra Verdi (Rossi)","people":[],"hours":8,
                              "cigHours":0,"suggestion":null},
                             {"kind":"team","key":"%s","label":"Squadra Bianchi","people":[],"hours":4,
                              "cigHours":0,"suggestion":null},
                             {"kind":"person","key":"%s","label":"Neri","people":[],"hours":2,"cigHours":0,
                              "suggestion":null}]
                            """.formatted(capo, capoSenzaSquadra, capoSenzaSquadra));
            lavorazione("team", capo.toString());
            lavorazione("team", capoSenzaSquadra.toString());
            lavorazione("person", capo.toString());
            lavorazione("company", "Edil Sud");
        });
        compito = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO todo_tasks (id, tenant_id, site_id, title, due_date, assignee_teams) "
                        + "VALUES (?, ?, ?, 'Scavo', '2026-12-10', CAST(? AS jsonb))",
                compito, tenantA, sito, "[\"%s\", \"%s\"]".formatted(capoSenzaSquadra, capo)));
    }

    private void lavorazione(String tipo, String chiave) {
        jdbc.update("INSERT INTO daily_report_works (id, tenant_id, report_id, group_kind, group_key) "
                + "VALUES (?, ?, ?, ?, ?)", UUID.randomUUID(), tenantA, rapportino, tipo, chiave);
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private UUID capo(UUID tenant, String cognome) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/workers/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"kind":"company","firstName":"Mario","lastName":"%s","hourlyCost":25,"active":true,"teamLeader":true}
                """.formatted(cognome))).andExpect(status().isOk());
        return id;
    }

    /** La parte della migrazione che traduce i dati (dal blocco {@code DO}), senza le funzioni che crea all'inizio. */
    private void eseguiMigrazione() {
        try {
            String sql = new String(new ClassPathResource("db/migration/V33__rapportini_su_squadre.sql")
                    .getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            // La migrazione gira con l'utente proprietario (senza RLS): qui, col ruolo applicativo, serve il contesto azienda.
            ContestoTenant.runAs(tenantA, () -> jdbc.execute(sql.substring(sql.indexOf("DO $$"))));
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private List<String> chiaviDelle(String tipo) {
        AtomicReference<List<String>> r = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> r.set(jdbc.queryForList(
                "SELECT group_key FROM daily_report_works WHERE report_id = ? AND group_kind = ? ORDER BY group_key",
                String.class, rapportino, tipo)));
        return r.get();
    }

    @Test
    void theTeamKeysBecomeTheSquadWhileUnmatchedAndOtherKindsStayAsTheyAre() {
        eseguiMigrazione();
        // Il caposquadra con squadra sul cantiere diventa la squadra; quello senza squadra resta com'era.
        assertThat(chiaviDelle("team")).containsExactlyInAnyOrder(squadra.toString(), capoSenzaSquadra.toString());
        // Persone e ditte non si toccano, anche se la chiave è lo stesso id del caposquadra.
        assertThat(chiaviDelle("person")).containsExactly(capo.toString());
        assertThat(chiaviDelle("company")).containsExactly("Edil Sud");
    }

    @Test
    void theSnapshotOfClosedReportsFollowsAndKeepsItsLabels() {
        eseguiMigrazione();
        AtomicReference<List<String>> chiavi = new AtomicReference<>();
        AtomicReference<List<String>> etichette = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> {
            chiavi.set(jdbc.queryForList("SELECT g ->> 'key' FROM daily_reports r, "
                    + "jsonb_array_elements(r.snapshot) WITH ORDINALITY e(g, o) WHERE r.id = ? ORDER BY o",
                    String.class, rapportino));
            etichette.set(jdbc.queryForList("SELECT g ->> 'label' FROM daily_reports r, "
                    + "jsonb_array_elements(r.snapshot) WITH ORDINALITY e(g, o) WHERE r.id = ? ORDER BY o",
                    String.class, rapportino));
        });
        assertThat(chiavi.get()).containsExactly(squadra.toString(), capoSenzaSquadra.toString(),
                capoSenzaSquadra.toString());
        assertThat(etichette.get()).containsExactly("Squadra Verdi (Rossi)", "Squadra Bianchi", "Neri");
    }

    @Test
    void theTeamsOfTheListToDoAreTranslatedInOrderAndAnUnmatchedOneStays() {
        eseguiMigrazione();
        AtomicReference<String> squadre = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> squadre.set(jdbc.queryForObject(
                "SELECT assignee_teams::text FROM todo_tasks WHERE id = ?", String.class, compito)));
        assertThat(squadre.get()).isEqualTo("[\"%s\", \"%s\"]".formatted(capoSenzaSquadra, squadra));
    }

    @Test
    void runningItTwiceChangesNothingMoreAndAChangedRowGetsANewVersion() {
        eseguiMigrazione();
        AtomicReference<Long> versione = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> versione.set(jdbc.queryForObject(
                "SELECT version FROM todo_tasks WHERE id = ?", Long.class, compito)));
        assertThat(versione.get()).isEqualTo(1L);
        eseguiMigrazione();
        ContestoTenant.runAs(tenantA, () -> versione.set(jdbc.queryForObject(
                "SELECT version FROM todo_tasks WHERE id = ?", Long.class, compito)));
        assertThat(versione.get()).isEqualTo(1L);
        assertThat(chiaviDelle("team")).containsExactlyInAnyOrder(squadra.toString(), capoSenzaSquadra.toString());
    }

    @Test
    void aSquadOfAnotherCompanyIsNeverUsedToTranslate() throws Exception {
        UUID sitoB = cantiere(tenantB);
        UUID capoB = capo(tenantB, "Neri");
        mvc.perform(put("/api/squads/" + UUID.randomUUID()).with(admin(tenantB)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"siteId\":\"%s\",\"name\":\"Squadra Neri\",\"leaderId\":\"%s\",\"active\":true}"
                        .formatted(sitoB, capoB))).andExpect(status().isOk());
        UUID compitoB = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO todo_tasks (id, tenant_id, site_id, title, due_date, assignee_teams) "
                        + "VALUES (?, ?, ?, 'Altro', '2026-12-10', CAST(? AS jsonb))",
                compitoB, tenantA, sito, "[\"%s\"]".formatted(capoB)));
        eseguiMigrazione();
        AtomicReference<String> squadre = new AtomicReference<>();
        ContestoTenant.runAs(tenantA, () -> squadre.set(jdbc.queryForObject(
                "SELECT assignee_teams::text FROM todo_tasks WHERE id = ?", String.class, compitoB)));
        assertThat(squadre.get()).isEqualTo("[\"%s\"]".formatted(capoB));
    }
}
