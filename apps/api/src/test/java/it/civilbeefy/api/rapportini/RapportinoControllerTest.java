package it.civilbeefy.api.rapportini;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Set;
import java.util.UUID;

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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Rapportino del giorno (voce 1.13a): presenti dalle ore effettive raggruppati per squadra e ditta, lavorazioni,
 * chiusura con fotografia, archivio, isolamento tra aziende, ambito «assegnati», idempotenza e permessi.
 */
@AutoConfigureMockMvc
class RapportinoControllerTest extends TestIntegrazioneBase {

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
    UUID capo;
    UUID squadra;
    UUID mario;
    UUID luca;
    UUID neri;
    final String ieri = LocalDate.now(ZoneId.of("Europe/Rome")).minusDays(1).toString();

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cc" }) {
                assegna(t, utente, "admin");
            }
        }
        sito = cantiere(tenantA, "u-cc");
        capo = persona("Verdi", "company", ",\"teamLeader\":true,\"siteId\":\"" + sito + "\"");
        mario = persona("Rossi", "company", ",\"siteId\":\"" + sito + "\",\"teamLeaderId\":\"" + capo + "\"");
        luca = persona("Bianchi", "company", ",\"siteId\":\"" + sito + "\"");
        neri = persona("Neri", "subcontract", ",\"companyName\":\"Edil Sud\",\"siteId\":\"" + sito + "\"");
        squadra = squadra(tenantA, sito, capo, "Squadra Verdi");
        inSquadra(tenantA, squadra, mario);
    }

    /** La squadra è il caposquadra (ADR 0066): lo mette sul cantiere e ne restituisce l'id. */
    private UUID squadra(UUID tenant, UUID sito, UUID capo, String nome) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE workers SET site_id = ? WHERE id = ?", sito, capo));
        return capo;
    }

    /** Mette una persona nella squadra del caposquadra. */
    private void inSquadra(UUID tenant, UUID squadra, UUID persona) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE workers SET team_leader_id = ? WHERE id = ?", squadra,
                persona));
    }

    private void assegna(UUID tenant, String utente, String codice) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                utente, tenant, codice));
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    /** Capocantiere: ore della ditta e del subappalto, rapportino in modifica (ambito dal ruolo nel database). */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com", "maestranze-personale:view",
                "maestranze-personale:edit", "maestranze-subappalto:view", "maestranze-subappalto:edit",
                "rapportini-giorno:view", "rapportini-giorno:edit", "rapportini-archivio:view");
    }

    private UUID cantiere(UUID tenant, String responsabile) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"%s","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8), responsabile))).andExpect(status().isOk());
        return id;
    }

    private UUID persona(String cognome, String tipo, String extra) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/workers/" + id).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content("""
                {"kind":"%s","firstName":"Mario","lastName":"%s","hourlyCost":25,"active":true%s}
                """.formatted(tipo, cognome, extra))).andExpect(status().isOk());
        return id;
    }

    /** Il capocantiere segna ore, cassa integrazione e lavorazione di una persona, ieri. */
    private void ore(UUID persona, String oreLavoro, String cig, String attivita, boolean conferma) throws Exception {
        mvc.perform(put("/api/work-hours/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":%s,
                         "cigHours":%s,"cigReason":"rain","managerActivity":"%s","confirmed":%s}
                        """.formatted(persona, sito, ieri, oreLavoro, cig, attivita, conferma)))
                .andExpect(status().isOk());
    }

    private ResultActions giorno(JwtRequestPostProcessor chi) throws Exception {
        return mvc.perform(get("/api/daily-reports/day").param("siteId", sito.toString()).param("date", ieri).with(chi));
    }

    private ResultActions rapportino(JwtRequestPostProcessor chi, UUID id, String meteo, String stato)
            throws Exception {
        return mvc.perform(put("/api/daily-reports/" + id).with(chi).contentType(MediaType.APPLICATION_JSON).content("""
                {"siteId":"%s","reportDate":"%s","weather":"%s","temperature":12.5,"notes":"Visita DL","status":"%s"}
                """.formatted(sito, ieri, meteo, stato)));
    }

    private static long versione(ResultActions risposta) throws Exception {
        return ((Number) JsonPath.read(risposta.andReturn().getResponse().getContentAsString(), "$.version")).longValue();
    }

    /** Come la outbox dopo il primo invio: con la versione nota al client (`If-Match`). */
    private ResultActions rapportino(JwtRequestPostProcessor chi, UUID id, String meteo, String stato, long versione)
            throws Exception {
        return mvc.perform(put("/api/daily-reports/" + id).with(chi).header("If-Match", "\"" + versione + "\"")
                .contentType(MediaType.APPLICATION_JSON).content("""
                {"siteId":"%s","reportDate":"%s","weather":"%s","temperature":12.5,"notes":"Visita DL","status":"%s"}
                """.formatted(sito, ieri, meteo, stato)));
    }

    private ResultActions lavorazione(JwtRequestPostProcessor chi, UUID id, UUID reportId, String tipo, String chiave,
                                      String testo) throws Exception {
        return mvc.perform(put("/api/daily-report-works/" + id).with(chi).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"reportId":"%s","siteId":"%s","reportDate":"%s","groupKind":"%s","groupKey":"%s",
                         "description":"%s"}
                        """.formatted(reportId, sito, ieri, tipo, chiave, testo)));
    }

    @Test
    void presentsComeFromEffectiveHoursGroupedByTeamPersonAndCompany() throws Exception {
        ore(capo, "8", "0", "Casseri pilastri", true);
        ore(mario, "4", "4", "Casseri pilastri", false);
        ore(luca, "8", "0", "Scavo", true);
        ore(neri, "6", "0", "Impianto", true);

        giorno(capocantiere(tenantA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.report").doesNotExist())
                .andExpect(jsonPath("$.site.name").value("Ponte"))
                .andExpect(jsonPath("$.unconfirmed").value(1))
                .andExpect(jsonPath("$.groups.length()").value(3))
                .andExpect(jsonPath("$.groups[0].kind").value("team"))
                .andExpect(jsonPath("$.groups[0].label").value("Squadra di Mario Verdi (Rossi)"))
                .andExpect(jsonPath("$.groups[0].hours").value(12))
                .andExpect(jsonPath("$.groups[0].cigHours").value(4))
                .andExpect(jsonPath("$.groups[0].suggestion").value("Casseri pilastri"))
                .andExpect(jsonPath("$.groups[0].people[0].hourlyCost").doesNotExist())
                .andExpect(jsonPath("$.groups[1].kind").value("person"))
                .andExpect(jsonPath("$.groups[1].label").value("Bianchi Mario"))
                .andExpect(jsonPath("$.groups[2].kind").value("company"))
                .andExpect(jsonPath("$.groups[2].key").value("Edil Sud"));
    }

    @Test
    void closingFreezesPresentsAndBlocksChangesUntilReopened() throws Exception {
        ore(luca, "8", "0", "Scavo", true);
        UUID id = UUID.randomUUID();
        rapportino(capocantiere(tenantA), id, "rain", "open").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("open"));
        lavorazione(capocantiere(tenantA), UUID.randomUUID(), id, "person", luca.toString(), "Scavo a sezione")
                .andExpect(status().isOk());
        long chiuso = versione(rapportino(capocantiere(tenantA), id, "rain", "closed").andExpect(status().isOk())
                .andExpect(jsonPath("$.closedBy").value("u-cc")));
        // Reinvio identico dalla outbox: idempotente.
        rapportino(capocantiere(tenantA), id, "rain", "closed").andExpect(status().isOk());

        ore(luca, "6", "2", "Scavo", true);
        giorno(capocantiere(tenantA))
                .andExpect(jsonPath("$.report.status").value("closed"))
                .andExpect(jsonPath("$.groups[0].hours").value(8))
                .andExpect(jsonPath("$.works[0].description").value("Scavo a sezione"));

        rapportino(capocantiere(tenantA), id, "sunny", "closed").andExpect(status().isConflict());
        lavorazione(capocantiere(tenantA), UUID.randomUUID(), id, "company", "Edil Nord", "Intonaci")
                .andExpect(status().isConflict());

        rapportino(capocantiere(tenantA), id, "rain", "open", chiuso).andExpect(status().isOk());
        giorno(capocantiere(tenantA)).andExpect(jsonPath("$.groups[0].hours").value(6))
                .andExpect(jsonPath("$.groups[0].cigHours").value(2));
    }

    @Test
    void anOfflineDraftDoesNotOverwriteNorReopenWhatAnotherWrote() throws Exception {
        // Voce 4.4: la bozza nata sul telefono arriva senza versione dopo che un collega ha scritto e chiuso.
        UUID id = UUID.randomUUID();
        rapportino(admin(tenantA), id, "rain", "open").andExpect(status().isOk());
        rapportino(capocantiere(tenantA), id, "sunny", "open").andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:civil-beefy:conflitto-versione"))
                .andExpect(jsonPath("$.current.weather").value("rain"));
        rapportino(capocantiere(tenantA), id, "rain", "open").andExpect(status().isOk());

        long chiuso = versione(rapportino(admin(tenantA), id, "rain", "closed").andExpect(status().isOk()));
        rapportino(capocantiere(tenantA), id, "rain", "open").andExpect(status().isConflict())
                .andExpect(jsonPath("$.current.status").value("closed"));
        rapportino(capocantiere(tenantA), id, "sunny", "closed").andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:civil-beefy:conflitto-versione"));
        // La stessa chiusura ripetuta resta idempotente; «Riapri e invia le mie» riparte dalla versione del server.
        rapportino(capocantiere(tenantA), id, "rain", "closed").andExpect(status().isOk())
                .andExpect(jsonPath("$.closedBy").value("u-admin"));
        rapportino(capocantiere(tenantA), id, "sunny", "open", chiuso).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("open"))
                .andExpect(jsonPath("$.weather").value("sunny"));
    }

    @Test
    void sameSiteAndDayIsOneReportAndOneWorkPerGroupEvenWithTwoIds() throws Exception {
        UUID primo = UUID.randomUUID();
        UUID lavoro = UUID.randomUUID();
        // La prima lavorazione scritta offline crea anche il rapportino.
        lavorazione(capocantiere(tenantA), lavoro, primo, "company", "Edil Sud", "Impianto").andExpect(status().isOk())
                .andExpect(jsonPath("$.reportId").value(primo.toString()));
        rapportino(capocantiere(tenantA), UUID.randomUUID(), "cloudy", "open").andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(primo.toString()));
        lavorazione(capocantiere(tenantA), UUID.randomUUID(), UUID.randomUUID(), "company", "Edil Sud", "Impianto elettrico")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(lavoro.toString()));
        giorno(capocantiere(tenantA)).andExpect(jsonPath("$.works.length()").value(1))
                .andExpect(jsonPath("$.works[0].description").value("Impianto elettrico"));
    }

    @Test
    void removingACompanyIsLogicalAndRepeatable() throws Exception {
        UUID lavoro = UUID.randomUUID();
        lavorazione(capocantiere(tenantA), lavoro, UUID.randomUUID(), "company", "Edil Nord", "Intonaci")
                .andExpect(status().isOk());
        mvc.perform(delete("/api/daily-report-works/" + lavoro).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/daily-report-works/" + lavoro).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        giorno(capocantiere(tenantA)).andExpect(jsonPath("$.works.length()").value(0));
    }

    @Test
    void archiveListsReportsAndDaysWithHoursButNoReport() throws Exception {
        ore(luca, "8", "0", "Scavo", true);
        String altroGiorno = LocalDate.parse(ieri).minusDays(2).toString();
        mvc.perform(put("/api/daily-reports/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","reportDate":"%s","weather":"sunny","status":"closed"}
                        """.formatted(sito, altroGiorno))).andExpect(status().isOk());

        mvc.perform(get("/api/daily-reports").param("siteId", sito.toString()).with(capocantiere(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days.length()").value(2))
                .andExpect(jsonPath("$.days[0].date").value(ieri))
                .andExpect(jsonPath("$.days[0].status").value("missing"))
                .andExpect(jsonPath("$.days[0].people").value(1))
                .andExpect(jsonPath("$.days[0].hours").value(8))
                .andExpect(jsonPath("$.days[1].status").value("closed"))
                .andExpect(jsonPath("$.days[1].weather").value("sunny"));
        mvc.perform(get("/api/daily-reports").param("siteId", sito.toString()).param("from", "2024-01-01")
                .with(capocantiere(tenantA))).andExpect(status().isBadRequest());
    }

    @Test
    void aTenantDoesNotSeeTheReportsOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        rapportino(capocantiere(tenantA), id, "sunny", "open").andExpect(status().isOk());
        giorno(capocantiere(tenantB)).andExpect(status().isNotFound());
        rapportino(capocantiere(tenantB), id, "rain", "open").andExpect(status().isNotFound());
        mvc.perform(get("/api/daily-reports").param("siteId", sito.toString()).with(capocantiere(tenantB)))
                .andExpect(status().isNotFound());
    }

    @Test
    void assignedScopeSeesOnlyOwnSitesAndPermissionsAreChecked() throws Exception {
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        assegna(tenantA, "u-altro", "capocantiere");
        JwtRequestPostProcessor altro = JwtDiTest.person(tenantA, "u-altro", "Altro", "x@example.com",
                "rapportini-giorno:view", "rapportini-giorno:edit");
        giorno(altro).andExpect(status().isNotFound());
        rapportino(altro, UUID.randomUUID(), "sunny", "open").andExpect(status().isNotFound());

        JwtRequestPostProcessor soloLettura = JwtDiTest.person(tenantA, "u-admin", "Admin", "a@example.com",
                "rapportini-giorno:view");
        giorno(soloLettura).andExpect(status().isOk());
        rapportino(soloLettura, UUID.randomUUID(), "sunny", "open").andExpect(status().isForbidden());
        JwtRequestPostProcessor operaio = JwtDiTest.person(tenantA, "u-admin", "Operaio", "o@example.com",
                "maestranze-ore:view", "maestranze-ore:edit");
        giorno(operaio).andExpect(status().isForbidden());
    }

    @Test
    void aStaleCopyDoesNotOverwriteAndRevivingADeletedWorkReusesTheActiveOne() throws Exception {
        UUID id = UUID.randomUUID();
        rapportino(capocantiere(tenantA), id, "rain", "open").andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(0));
        rapportino(capocantiere(tenantA), id, "sunny", "open", 0).andExpect(status().isOk());
        mvc.perform(put("/api/daily-reports/" + id).with(capocantiere(tenantA)).header("If-Match", "\"0\"")
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","reportDate":"%s","weather":"fog","status":"open"}
                        """.formatted(sito, ieri)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.current.weather").value("sunny"));

        UUID primo = UUID.randomUUID();
        UUID secondo = UUID.randomUUID();
        lavorazione(capocantiere(tenantA), primo, id, "company", "Edil Nord", "Intonaci").andExpect(status().isOk());
        mvc.perform(delete("/api/daily-report-works/" + primo).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        lavorazione(capocantiere(tenantA), secondo, id, "company", "Edil Nord", "Tinteggiature").andExpect(status().isOk());
        // Reinvio dalla outbox della prima, già cancellata: aggiorna quella attiva invece di violare l'unicità.
        lavorazione(capocantiere(tenantA), primo, id, "company", "Edil Nord", "Intonaci e tinteggiature")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(secondo.toString()));
    }

    @Test
    void reportsAreNotInTheFuture() throws Exception {
        mvc.perform(put("/api/daily-reports/" + UUID.randomUUID()).with(capocantiere(tenantA))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"siteId":"%s","reportDate":"%s","status":"open"}
                        """.formatted(sito, LocalDate.now().plusDays(3)))).andExpect(status().isUnprocessableEntity());
        rapportino(capocantiere(tenantA), UUID.randomUUID(), "tornado", "open").andExpect(status().isBadRequest());
    }


    @Test
    void theGroupKeyOfASquadIsTheSquadAndItsNameIsTheLabel() throws Exception {
        ore(capo, "8", "0", "Casseri", true);
        ore(mario, "4", "0", "Casseri", true);
        giorno(capocantiere(tenantA))
                .andExpect(jsonPath("$.groups[0].kind").value("team"))
                .andExpect(jsonPath("$.groups[0].key").value(squadra.toString()))
                .andExpect(jsonPath("$.groups[0].label").value("Squadra di Mario Verdi (Rossi)"));
        // La fotografia di chiusura conserva la chiave della squadra.
        UUID id = UUID.randomUUID();
        rapportino(capocantiere(tenantA), id, "sunny", "closed").andExpect(status().isOk());
        giorno(capocantiere(tenantA)).andExpect(jsonPath("$.groups[0].key").value(squadra.toString()));
    }

    @Test
    void aPersonOfASquadOfAnotherSiteIsOneCardOnThisSite() throws Exception {
        UUID altroSito = cantiere(tenantA, "u-cc");
        UUID capoB = persona("Blu", "company", ",\"teamLeader\":true,\"siteId\":\"" + altroSito + "\"");
        UUID anna = persona("Gialli", "company", ",\"siteId\":\"" + sito + "\"");
        inSquadra(tenantA, squadra(tenantA, altroSito, capoB, "Squadra Blu"), anna);
        // Anna ha ore su «sito» ma la sua squadra è su un altro cantiere: nel rapportino di «sito» è una scheda sua.
        ore(anna, "8", "0", "Scavo", true);
        giorno(capocantiere(tenantA))
                .andExpect(jsonPath("$.groups.length()").value(1))
                .andExpect(jsonPath("$.groups[0].kind").value("person"))
                .andExpect(jsonPath("$.groups[0].key").value(anna.toString()));
    }

    @Test
    void aPersonRemovedFromTheSquadIsNoLongerGroupedWithIt() throws Exception {
        ContestoTenant.runAs(tenantA, () -> jdbc.update("UPDATE workers SET team_leader_id = NULL WHERE id = ?", mario));
        ore(capo, "8", "0", "Casseri", true);
        ore(mario, "4", "0", "Casseri", true);
        giorno(capocantiere(tenantA))
                .andExpect(jsonPath("$.groups.length()").value(2))
                .andExpect(jsonPath("$.groups[?(@.kind=='team')].label").value("Squadra di Mario Verdi"))
                .andExpect(jsonPath("$.groups[?(@.kind=='person')].key").value(mario.toString()));
    }

    @Test
    void dayPhotosFollowTheReportRules() throws Exception {
        UUID id = UUID.randomUUID();
        rapportino(capocantiere(tenantA), id, "sunny", "open").andExpect(status().isOk());
        JwtRequestPostProcessor conFoto = JwtDiTest.person(tenantA, "u-cc", "Capocantiere", "cc@example.com",
                "rapportini-giorno:view", "rapportini-giorno:edit", "attachments:read", "attachments:write");
        JwtRequestPostProcessor soloFoto = JwtDiTest.person(tenantA, "u-cc", "Capocantiere", "cc@example.com",
                "attachments:read", "attachments:write");
        JwtRequestPostProcessor altraAzienda = JwtDiTest.person(tenantB, "u-x", "X", "x@example.com",
                "rapportini-giorno:view", "rapportini-giorno:edit", "attachments:read", "attachments:write");

        mvc.perform(get("/api/attachments").param("entityType", "daily_reports").param("entityId", id.toString())
                .with(conFoto)).andExpect(status().isOk());
        // Senza il permesso del rapportino la foto non si legge, e un'altra azienda non vede nulla.
        mvc.perform(get("/api/attachments").param("entityType", "daily_reports").param("entityId", id.toString())
                .with(soloFoto)).andExpect(status().isForbidden());
        mvc.perform(get("/api/attachments").param("entityType", "daily_reports").param("entityId", id.toString())
                .with(altraAzienda)).andExpect(status().isForbidden());

        // Chiuso: si leggono e una foto scattata offline può ancora arrivare.
        rapportino(capocantiere(tenantA), id, "sunny", "closed").andExpect(status().isOk());
        mvc.perform(get("/api/attachments").param("entityType", "daily_reports").param("entityId", id.toString())
                .with(conFoto)).andExpect(status().isOk());
        mvc.perform(post("/api/attachments/upload-url").with(conFoto).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"id":"%s","entityType":"daily_reports","entityId":"%s","filename":"giorno.jpg",
                         "mimeType":"image/jpeg","sizeBytes":1024}
                        """.formatted(UUID.randomUUID(), id))).andExpect(status().isOk());
        // Senza permesso di modifica del rapportino non si aggiunge nulla.
        mvc.perform(post("/api/attachments/upload-url").with(soloFoto).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"id":"%s","entityType":"daily_reports","entityId":"%s","filename":"giorno.jpg",
                         "mimeType":"image/jpeg","sizeBytes":1024}
                        """.formatted(UUID.randomUUID(), id))).andExpect(status().isForbidden());
    }
}
