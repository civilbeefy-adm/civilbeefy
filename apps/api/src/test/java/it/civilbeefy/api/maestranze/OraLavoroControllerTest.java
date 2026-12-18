package it.civilbeefy.api.maestranze;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
 * Ore del giorno (voci 1.12b-e): chi scrive cosa, conferma e giallo, squadra, cassa integrazione (anche proposta
 * dall'operaio, con il motivo), isolamento tra aziende, idempotenza e controllo di riga delle foto.
 */
@AutoConfigureMockMvc
class OraLavoroControllerTest extends TestIntegrazioneBase {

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
    UUID mario;
    UUID luca;
    UUID squadraVerdi;
    UUID subappalto;
    final String oggi = LocalDate.now(ZoneId.of("Europe/Rome")).minusDays(1).toString();

    @BeforeEach
    void setUp() throws Exception {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            for (String utente : new String[] { "u-admin", "u-cc", "u-cc-ditta" }) {
                ContestoTenant.runAs(t, () -> jdbc.update(
                        "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                                + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                        utente, t));
            }
        }
        sito = cantiere(tenantA);
        altroSito = cantiere(tenantA);
        capo = persona(tenantA, "Verdi", "company", ",\"teamLeader\":true,\"userId\":\"u-capo\",\"siteId\":\"" + sito + "\"");
        mario = persona(tenantA, "Rossi", "company",
                ",\"userId\":\"u-mario\",\"siteId\":\"" + sito + "\",\"teamLeaderId\":\"" + capo + "\"");
        luca = persona(tenantA, "Bianchi", "company", ",\"userId\":\"u-luca\",\"siteId\":\"" + sito + "\"");
        subappalto = persona(tenantA, "Neri", "subcontract", ",\"companyName\":\"Edil Sud\",\"siteId\":\"" + sito + "\"");
        squadraVerdi = squadra(tenantA, sito, capo, "Squadra Verdi");
        inSquadra(tenantA, squadraVerdi, mario);
    }

    /**
     * La squadra è il caposquadra (ADR 0066): lo mette sul cantiere e ne restituisce l'id. Il suo periodo nello
     * storico parte da 30 giorni fa, così vale anche per le ore dei giorni passati.
     */
    private UUID squadra(UUID tenant, UUID sito, UUID capo, String nome) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE workers SET site_id = ? WHERE id = ?", sito, capo));
        retrodata(tenant, capo);
        return capo;
    }

    /** Mette una persona nella squadra del caposquadra da 30 giorni fa (senza toccare il cantiere della sua scheda). */
    private void inSquadra(UUID tenant, UUID squadra, UUID persona) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE workers SET team_leader_id = ? WHERE id = ?", squadra,
                persona));
        retrodata(tenant, persona);
    }

    private void retrodata(UUID tenant, UUID persona) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE team_leader_history SET valid_from = valid_from - "
                + "interval '30 days' WHERE worker_id = ? AND valid_until IS NULL", persona));
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private JwtRequestPostProcessor operaio(String sub) {
        return JwtDiTest.person(tenantA, sub, "Operaio", "o@example.com", "maestranze-ore:view", "maestranze-ore:edit");
    }

    private JwtRequestPostProcessor caposquadra() {
        return JwtDiTest.person(tenantA, "u-capo", "Capo", "c@example.com", "maestranze-ore:view",
                "maestranze-ore:edit", "maestranze-squadra:view", "maestranze-squadra:edit");
    }

    /** Capocantiere con ditta e subappalto (ambito «tutti» dal ruolo nel database). */
    private JwtRequestPostProcessor capocantiere(UUID tenant) {
        return JwtDiTest.person(tenant, "u-cc", "Capocantiere", "cc@example.com", "maestranze-personale:view",
                "maestranze-personale:edit", "maestranze-subappalto:view", "maestranze-subappalto:edit",
                "attachments:read", "attachments:write");
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private UUID persona(UUID tenant, String cognome, String tipo, String extra) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/workers/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"kind":"%s","firstName":"Mario","lastName":"%s","hourlyCost":25,"active":true%s}
                """.formatted(tipo, cognome, extra))).andExpect(status().isOk());
        return id;
    }

    private ResultActions ore(JwtRequestPostProcessor chi, UUID id, String corpo) throws Exception {
        return mvc.perform(put("/api/work-hours/" + id).with(chi).contentType(MediaType.APPLICATION_JSON).content(corpo));
    }

    private String operaioScrive(UUID persona, UUID cantiere, String oreLavoro, boolean invia) {
        return """
                {"role":"worker","workerId":"%s","siteId":"%s","workDate":"%s","workerHours":%s,
                 "workerActivity":"Casseri pilastri","send":%s}
                """.formatted(persona, cantiere, oggi, oreLavoro, invia);
    }

    private String capocantiereScrive(UUID persona, String oreLavoro, String cig, boolean conferma) {
        return """
                {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":%s,"cigHours":%s,
                 "cigReason":"rain","confirmed":%s}
                """.formatted(persona, sito, oggi, oreLavoro, cig, conferma);
    }

    @Test
    void workerEntersManagerCorrectsAndConfirmsThenWorkerCannotChange() throws Exception {
        UUID id = UUID.randomUUID();
        ore(operaio("u-mario"), id, operaioScrive(mario, sito, "8", true))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerSentAt").exists())
                .andExpect(jsonPath("$.effectiveHours").value(8));
        ore(operaio("u-mario"), id, operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());

        ore(capocantiere(tenantA), id, capocantiereScrive(mario, "7.5", "0", true))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerHours").value(8))
                .andExpect(jsonPath("$.effectiveHours").value(7.5))
                .andExpect(jsonPath("$.differs").value(true))
                .andExpect(jsonPath("$.confirmedBy").value("u-cc"));

        ore(operaio("u-mario"), id, operaioScrive(mario, sito, "9", true)).andExpect(status().isConflict());
        mvc.perform(get("/api/work-hours/mine").param("from", oggi).with(operaio("u-mario")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me.lastName").value("Rossi"))
                .andExpect(jsonPath("$.me.hourlyCost").doesNotExist())
                .andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.rows[0].managerHours").value(7.5))
                .andExpect(jsonPath("$.sites[0].name").value("Ponte"));
    }

    @Test
    void aWorkerWritesOnlyHisOwnHoursOnHisSite() throws Exception {
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(luca, sito, "8", false)).andExpect(status().isForbidden());
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, altroSito, "8", false))
                .andExpect(status().isUnprocessableEntity());
        ore(operaio("u-mario"), UUID.randomUUID(), """
                {"role":"worker","workerId":"%s","siteId":"%s","workDate":"%s","workerHours":8}
                """.formatted(mario, sito, LocalDate.now().plusDays(3))).andExpect(status().isUnprocessableEntity());
        ore(operaio("u-mario"), UUID.randomUUID(), capocantiereScrive(mario, "8", "0", true))
                .andExpect(status().isForbidden());
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, sito, "25", false))
                .andExpect(status().isBadRequest());
    }

    @Test
    void teamLeaderWritesForHisTeamOnly() throws Exception {
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(capo, sito, "8", true)).andExpect(status().isOk());
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(luca, sito, "8", true)).andExpect(status().isForbidden());

        mvc.perform(get("/api/work-hours/team").param("from", oggi).with(caposquadra()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me.lastName").value("Verdi"))
                .andExpect(jsonPath("$.people.length()").value(2))
                .andExpect(jsonPath("$.rows.length()").value(2));
    }

    @Test
    void sameWorkerSiteAndDayIsOneRowEvenWithTwoIds() throws Exception {
        UUID primo = UUID.randomUUID();
        ore(operaio("u-mario"), primo, operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());
        ore(capocantiere(tenantA), UUID.randomUUID(), capocantiereScrive(mario, "6", "2", false))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(primo.toString()))
                .andExpect(jsonPath("$.cigHours").value(2))
                .andExpect(jsonPath("$.workerHours").value(8));
    }

    /** Proposta dell'operaio o del caposquadra con il motivo; il capocantiere la conferma o la cambia (in giallo). */
    @Test
    void workerProposesCigWithReasonAndManagerConfirmsOrChangesIt() throws Exception {
        String proposta = """
                {"role":"worker","workerId":"%s","siteId":"%s","workDate":"%s","workerHours":4,
                 "workerCigHours":4,"workerCigReason":%s,"send":true}
                """;
        UUID id = UUID.randomUUID();
        ore(operaio("u-mario"), id, proposta.formatted(mario, sito, oggi, "null")).andExpect(status().isBadRequest());
        ore(operaio("u-mario"), id, proposta.formatted(mario, sito, oggi, "\"hail\"")).andExpect(status().isBadRequest());
        ore(operaio("u-mario"), id, """
                {"role":"worker","workerId":"%s","siteId":"%s","workDate":"%s","workerHours":20,
                 "workerCigHours":6,"workerCigReason":"rain","send":true}
                """.formatted(mario, sito, oggi)).andExpect(status().isBadRequest());

        ore(operaio("u-mario"), id, proposta.formatted(mario, sito, oggi, "\"rain\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerCigHours").value(4))
                .andExpect(jsonPath("$.workerCigReason").value("rain"))
                .andExpect(jsonPath("$.cigHours").doesNotExist())
                .andExpect(jsonPath("$.effectiveCigHours").value(4))
                .andExpect(jsonPath("$.effectiveCigReason").value("rain"))
                .andExpect(jsonPath("$.cigDiffers").value(false));

        // Il capocantiere corregge solo le ore: la proposta resta quella che conta.
        ore(capocantiere(tenantA), id, """
                {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":4,"confirmed":true}
                """.formatted(mario, sito, oggi))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.effectiveCigHours").value(4))
                .andExpect(jsonPath("$.cigDiffers").value(false));

        // Il capocantiere cambia il motivo: conta il suo, in giallo.
        ore(capocantiere(tenantA), id, """
                {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":4,"cigHours":4,
                 "cigReason":"wind","confirmed":true}
                """.formatted(mario, sito, oggi))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.effectiveCigReason").value("wind"))
                .andExpect(jsonPath("$.workerCigReason").value("rain"))
                .andExpect(jsonPath("$.cigDiffers").value(true));

        // Il caposquadra propone la cassa integrazione per la sua squadra, non per altri.
        ore(caposquadra(), UUID.randomUUID(), proposta.formatted(capo, sito, oggi, "\"snow_frost\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.effectiveCigReason").value("snow_frost"));
        ore(caposquadra(), UUID.randomUUID(), proposta.formatted(luca, sito, oggi, "\"snow_frost\""))
                .andExpect(status().isForbidden());
    }

    /** Meteo della giornata (voce 1.12u): lo indica l'operaio con le ore, il capocantiere lo legge e non lo cambia. */
    @Test
    void workerSendsWeatherWithHours() throws Exception {
        String operaio = """
                {"role":"worker","workerId":"%s","siteId":"%s","workDate":"%s","workerHours":8,
                 "workerWeather":%s,"send":true}
                """;
        UUID id = UUID.randomUUID();
        ore(operaio("u-mario"), id, operaio.formatted(mario, sito, oggi, "\"hail\"")).andExpect(status().isBadRequest());
        ore(operaio("u-mario"), id, operaio.formatted(mario, sito, oggi, "\"rain\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerWeather").value("rain"));

        ore(capocantiere(tenantA), id, """
                {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":8,
                 "workerWeather":"sunny","confirmed":true}
                """.formatted(mario, sito, oggi))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerWeather").value("rain"));
    }

    @Test
    void siteTableShowsOnlyTheKindsTheManagerCanSee() throws Exception {
        ore(capocantiere(tenantA), UUID.randomUUID(), capocantiereScrive(subappalto, "8", "0", false)).andExpect(status().isOk());
        ore(capocantiere(tenantA), UUID.randomUUID(), capocantiereScrive(luca, "8", "0", false)).andExpect(status().isOk());

        mvc.perform(get("/api/work-hours").param("siteId", sito.toString()).param("from", oggi).with(capocantiere(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rows.length()").value(2))
                .andExpect(jsonPath("$.people.length()").value(4));

        JwtRequestPostProcessor soloDitta = JwtDiTest.person(tenantA, "u-cc-ditta", "CC", "d@example.com",
                "maestranze-personale:view", "maestranze-personale:edit");
        mvc.perform(get("/api/work-hours").param("siteId", sito.toString()).param("from", oggi).with(soloDitta))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.people.length()").value(3));
        ore(soloDitta, UUID.randomUUID(), capocantiereScrive(subappalto, "4", "0", false)).andExpect(status().isForbidden());
    }

    /** Voce 1.12f: la persona del subappalto con utente collegato invia le sue ore, il capocantiere le verifica. */
    @Test
    void aSubcontractWorkerSendsHisHoursAndTheManagerVerifiesThem() throws Exception {
        UUID neri = persona(tenantA, "Neri", "piecework",
                ",\"companyName\":\"Neri Pietro\",\"userId\":\"u-neri\",\"siteId\":\"" + sito + "\"");
        UUID id = UUID.randomUUID();
        ore(operaio("u-neri"), id, operaioScrive(neri, sito, "9", true))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workerSentAt").exists())
                .andExpect(jsonPath("$.confirmedAt").doesNotExist());
        // Solo le sue: non quelle di un altro del subappalto né della ditta.
        ore(operaio("u-neri"), UUID.randomUUID(), operaioScrive(subappalto, sito, "8", true))
                .andExpect(status().isForbidden());
        ore(operaio("u-neri"), UUID.randomUUID(), operaioScrive(luca, sito, "8", true)).andExpect(status().isForbidden());
        // Il pallino del menu: una riga da verificare, solo per chi gestisce il subappalto e solo nella sua azienda.
        mvc.perform(get("/api/work-hours/to-verify/count").with(capocantiere(tenantA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(1))
                .andExpect(jsonPath("$.firstDate").value(oggi))
                .andExpect(jsonPath("$.firstSiteId").value(sito.toString()));
        mvc.perform(get("/api/work-hours/to-verify/count").with(capocantiere(tenantB)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(0))
                .andExpect(jsonPath("$.firstSiteId").doesNotExist());
        mvc.perform(get("/api/work-hours/to-verify/count").with(operaio("u-neri"))).andExpect(status().isForbidden());
        // Un capocantiere con i soli cantieri assegnati non conta le righe di un cantiere che non è suo.
        ContestoTenant.runAs(tenantA, () -> jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) "
                + "SELECT tenant_id, 'u-cc-suoi', id FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'",
                tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        mvc.perform(get("/api/work-hours/to-verify/count").with(JwtDiTest.person(tenantA, "u-cc-suoi", "CC",
                        "s@example.com", "maestranze-subappalto:view")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count").value(0));
        mvc.perform(get("/api/work-hours/mine").param("from", oggi).with(operaio("u-neri")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me.kind").value("piecework"))
                .andExpect(jsonPath("$.me.sendsOwnHours").value(false))
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.rows.length()").value(1));

        // Il capocantiere vede le ore inviate, sa chi le invia da sé e non vede l'utente collegato.
        mvc.perform(get("/api/work-hours").param("siteId", sito.toString()).param("from", oggi).with(capocantiere(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.people[?(@.id=='" + neri + "')].sendsOwnHours").value(true))
                .andExpect(jsonPath("$.people[?(@.id=='" + subappalto + "')].sendsOwnHours").value(false))
                .andExpect(jsonPath("$.people[0].userId").doesNotExist())
                .andExpect(jsonPath("$.rows[?(@.workerId=='" + neri + "')].workerHours").value(9.0));
        // Corregge e conferma: in giallo, e la persona non cambia più le ore.
        ore(capocantiere(tenantA), id, capocantiereScrive(neri, "8", "0", true))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.differs").value(true))
                .andExpect(jsonPath("$.effectiveHours").value(8));
        ore(operaio("u-neri"), id, operaioScrive(neri, sito, "10", true)).andExpect(status().isConflict());
        mvc.perform(get("/api/work-hours/to-verify/count").with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.count").value(0));
        // Un capocantiere di un'altra azienda non la vede né la tocca.
        ore(capocantiere(tenantB), id, capocantiereScrive(neri, "1", "0", true)).andExpect(status().isUnprocessableEntity());
    }

    /** Voce 1.12h: costo delle ore del cantiere (ore × costo orario) e contatore dei fogli, solo con l'elenco. */
    @Test
    void weekCostIsHoursTimesHourlyCostWithSheetCounters() throws Exception {
        // Rossi invia 8 e il capocantiere le lascia (uguali); Bianchi invia 8 e il capocantiere scrive 6 (diverse);
        // Neri (subappalto) ha solo le ore del capocantiere (senza foglio). Costo orario 25 per tutti.
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());
        ore(operaio("u-luca"), UUID.randomUUID(), operaioScrive(luca, sito, "8", true)).andExpect(status().isOk());
        ore(capocantiere(tenantA), UUID.randomUUID(), capocantiereScrive(luca, "6", "2", true)).andExpect(status().isOk());
        ore(capocantiere(tenantA), UUID.randomUUID(), capocantiereScrive(subappalto, "4", "0", false))
                .andExpect(status().isOk());
        JwtRequestPostProcessor elenco = JwtDiTest.person(tenantA, "u-admin", "Amministrativo", "am@example.com",
                "maestranze-elenco:view");

        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).param("from", oggi).with(elenco))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.people.length()").value(3))
                .andExpect(jsonPath("$.people[0].lastName").value("Bianchi"))
                .andExpect(jsonPath("$.people[0].hours").value(6))
                .andExpect(jsonPath("$.people[0].cigHours").value(2))
                .andExpect(jsonPath("$.people[0].cost").value(150))
                .andExpect(jsonPath("$.people[0].days[0].sheet").value("different"))
                .andExpect(jsonPath("$.people[0].days[0].confirmed").value(true))
                .andExpect(jsonPath("$.totals.hours").value(18))
                .andExpect(jsonPath("$.totals.cost").value(450))
                .andExpect(jsonPath("$.totals.same").value(1))
                .andExpect(jsonPath("$.totals.different").value(1))
                .andExpect(jsonPath("$.totals.noSheet").value(1))
                .andExpect(jsonPath("$.totals.withoutCost").value(0));

        // Senza costo orario (0, non inserito): la persona resta con le ore, il costo è vuoto e il totale la esclude.
        ContestoTenant.runAs(tenantA, () -> jdbc.update("UPDATE workers SET hourly_cost = 0 WHERE id = ?", subappalto));
        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).param("from", oggi).with(elenco))
                .andExpect(jsonPath("$.totals.cost").value(350))
                .andExpect(jsonPath("$.totals.withoutCost").value(1));

        // Le pagine delle ore non danno il costo: il capocantiere senza l'elenco non lo legge; l'altra azienda no.
        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).with(capocantiere(tenantA)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).with(operaio("u-mario")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).with(
                JwtDiTest.person(tenantB, "u-admin", "Altra", "x@example.com", "maestranze-elenco:view")))
                .andExpect(status().isNotFound());

        // Ambito «assegnati»: con l'elenco ma senza essere sul cantiere, il costo non si vede (404, non si rivela).
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'",
                    tenantA);
            jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT tenant_id, 'u-cc-altro', id "
                    + "FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'", tenantA);
        });
        mvc.perform(get("/api/work-hours/costs").param("siteId", sito.toString()).with(JwtDiTest.person(tenantA,
                "u-cc-altro", "Altro", "y@example.com", "maestranze-elenco:view")))
                .andExpect(status().isNotFound());
    }

    @Test
    void aTenantDoesNotSeeTheHoursOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        ore(capocantiere(tenantA), id, capocantiereScrive(luca, "8", "0", false)).andExpect(status().isOk());

        mvc.perform(get("/api/work-hours").param("siteId", sito.toString()).with(capocantiere(tenantB)))
                .andExpect(status().isNotFound());
        ore(capocantiere(tenantB), id, capocantiereScrive(luca, "8", "0", false))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(delete("/api/work-hours/" + id).with(capocantiere(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/work-hours").param("siteId", sito.toString()).param("from", oggi).with(capocantiere(tenantA)))
                .andExpect(jsonPath("$.rows.length()").value(1));
    }

    @Test
    void deleteIsLogicalRepeatableAndOnlyForTheManager() throws Exception {
        UUID id = UUID.randomUUID();
        ore(operaio("u-mario"), id, operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());
        mvc.perform(delete("/api/work-hours/" + id).with(operaio("u-mario"))).andExpect(status().isForbidden());
        mvc.perform(delete("/api/work-hours/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/work-hours/" + id).with(capocantiere(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/work-hours/mine").param("from", oggi).with(operaio("u-mario")))
                .andExpect(jsonPath("$.rows.length()").value(0));
    }

    @Test
    void userWithoutWorkerSeesNoHours() throws Exception {
        mvc.perform(get("/api/work-hours/mine").with(operaio("u-sconosciuto")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me").doesNotExist())
                .andExpect(jsonPath("$.rows.length()").value(0));
        mvc.perform(get("/api/work-hours/mine").param("from", "2026-01-01").param("to", "2026-12-31")
                .with(operaio("u-mario"))).andExpect(status().isBadRequest());
    }

    @Test
    void activityPhotosFollowTheRowRules() throws Exception {
        UUID riga = UUID.randomUUID();
        ore(operaio("u-mario"), riga, operaioScrive(mario, sito, "8", true)).andExpect(status().isOk());
        JwtRequestPostProcessor marioFoto = JwtDiTest.person(tenantA, "u-mario", "Mario", "m@example.com",
                "maestranze-ore:view", "maestranze-ore:edit", "attachments:read", "attachments:write");
        JwtRequestPostProcessor lucaFoto = JwtDiTest.person(tenantA, "u-luca", "Luca", "l@example.com",
                "maestranze-ore:view", "maestranze-ore:edit", "attachments:read", "attachments:write");

        for (JwtRequestPostProcessor chi : new JwtRequestPostProcessor[] { marioFoto, capocantiere(tenantA) }) {
            mvc.perform(get("/api/attachments").param("entityType", "work_hours").param("entityId", riga.toString())
                    .with(chi)).andExpect(status().isOk());
        }
        mvc.perform(get("/api/attachments").param("entityType", "work_hours").param("entityId", riga.toString())
                .with(lucaFoto)).andExpect(status().isForbidden());
    }


    @Test
    void theSiteOfAPersonInASquadIsTheSquadSiteAndNotTheSavedOne() throws Exception {
        // Mario è nella squadra del cantiere «sito», anche se la scheda dice altro.
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, sito, "8", false)).andExpect(status().isOk());
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, altroSito, "8", false))
                .andExpect(status().isUnprocessableEntity());

        // Una persona con la scheda sul cantiere A ma in una squadra del cantiere B lavora sul B.
        UUID anna = persona(tenantA, "Gialli", "company", ",\"userId\":\"u-anna\",\"siteId\":\"" + sito + "\"");
        UUID capoB = persona(tenantA, "Blu", "company", ",\"teamLeader\":true,\"siteId\":\"" + altroSito + "\"");
        UUID squadraB = squadra(tenantA, altroSito, capoB, "Squadra Blu");
        inSquadra(tenantA, squadraB, anna);
        ore(operaio("u-anna"), UUID.randomUUID(), operaioScrive(anna, sito, "8", false))
                .andExpect(status().isUnprocessableEntity());
        ore(operaio("u-anna"), UUID.randomUUID(), operaioScrive(anna, altroSito, "8", false))
                .andExpect(status().isOk());
    }

    @Test
    void theTeamLeaderOnlyWritesForPeopleInHisSquadThatDay() throws Exception {
        // Mario è uscito dalla squadra 10 giorni fa: il caposquadra non scrive più per lui.
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("UPDATE workers SET team_leader_id = NULL WHERE id = ?", mario);
            jdbc.update("UPDATE team_leader_history SET valid_until = now() - interval '10 days' WHERE worker_id = ?",
                    mario);
        });
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(mario, sito, "8", true)).andExpect(status().isForbidden());
        mvc.perform(get("/api/work-hours/team").param("from", oggi).with(caposquadra()))
                .andExpect(jsonPath("$.people.length()").value(1));
    }

    @Test
    void thePeopleOfTheViewKnowTheirSquadAndLeader() throws Exception {
        mvc.perform(get("/api/work-hours/team").param("from", oggi).with(caposquadra()))
                .andExpect(jsonPath("$.me.squadName").value("Squadra di Mario Verdi"))
                .andExpect(jsonPath("$.people[?(@.lastName=='Rossi')].teamLeaderId").value(capo.toString()))
                .andExpect(jsonPath("$.people[?(@.lastName=='Rossi')].squadId").value(squadraVerdi.toString()));
    }

    @Test
    void aWorkerSeesTheNamesOfHisSquadButOnlyHisOwnHours() throws Exception {
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(capo, sito, "8", true)).andExpect(status().isOk());
        ore(operaio("u-mario"), UUID.randomUUID(), operaioScrive(mario, sito, "7", true)).andExpect(status().isOk());

        mvc.perform(get("/api/work-hours/mine").param("from", oggi).with(operaio("u-mario")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me.lastName").value("Rossi"))
                .andExpect(jsonPath("$.people.length()").value(2))
                .andExpect(jsonPath("$.people[0].lastName").value("Verdi"))
                .andExpect(jsonPath("$.people[1].lastName").value("Rossi"))
                .andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.rows[0].workerId").value(mario.toString()));

        mvc.perform(get("/api/work-hours/mine").param("from", oggi).with(operaio("u-luca")))
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.people[0].lastName").value("Bianchi"));
    }

    @Test
    void aMemberWithTheTeamPermissionSeesOnlyHimselfInTheTeamView() throws Exception {
        ore(caposquadra(), UUID.randomUUID(), operaioScrive(capo, sito, "8", true)).andExpect(status().isOk());
        // Mario è nella squadra di Verdi e non la guida: anche con il permesso della squadra non vede gli altri.
        var membro = JwtDiTest.person(tenantA, "u-mario", "Mario", "m@example.com", "maestranze-ore:view",
                "maestranze-squadra:view");
        mvc.perform(get("/api/work-hours/team").param("from", oggi).with(membro))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.me").doesNotExist())
                .andExpect(jsonPath("$.people.length()").value(0))
                .andExpect(jsonPath("$.rows.length()").value(0));
    }

    @Test
    void absenceReasonIsKeptOnlyForZeroHoursAndValidated() throws Exception {
        UUID riga = UUID.randomUUID();
        String assente = """
                {"role":"manager","workerId":"%s","siteId":"%s","workDate":"%s","managerHours":0,
                 "confirmed":true,"absenceReason":"sick"}
                """.formatted(mario, sito, oggi);
        ore(capocantiere(tenantA), riga, assente).andExpect(status().isOk())
                .andExpect(jsonPath("$.absenceReason").value("sick"));
        // Idempotente: la stessa scrittura ripetuta dalla outbox dà lo stesso risultato.
        ore(capocantiere(tenantA), riga, assente).andExpect(status().isOk())
                .andExpect(jsonPath("$.absenceReason").value("sick"));
        // Con ore segnate il motivo si perde.
        ore(capocantiere(tenantA), riga, capocantiereScrive(mario, "8", "0", true).replace("\"confirmed\"",
                "\"absenceReason\":\"holiday\",\"confirmed\"")).andExpect(status().isOk())
                .andExpect(jsonPath("$.absenceReason").doesNotExist());
        // Un valore fuori elenco è rifiutato.
        ore(capocantiere(tenantA), UUID.randomUUID(), assente.replace("sick", "boh"))
                .andExpect(status().isBadRequest());
    }
}
