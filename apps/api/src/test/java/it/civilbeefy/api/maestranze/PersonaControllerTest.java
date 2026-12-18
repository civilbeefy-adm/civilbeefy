package it.civilbeefy.api.maestranze;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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

/** Elenco personale: permessi, isolamento tra tenant, cantiere e caposquadra validi, idempotenza (voce 1.12a). */
@AutoConfigureMockMvc
class PersonaControllerTest extends TestIntegrazioneBase {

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

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            ContestoTenant.runAs(t, () -> jdbc.update(
                    "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                            + "SELECT tenant_id, 'u-admin', id FROM tenant_roles WHERE tenant_id = ? AND code = 'admin'",
                    t));
        }
    }

    private JwtRequestPostProcessor admin(UUID tenant) {
        return JwtDiTest.person(tenant, "u-admin", "Admin", "a@example.com", "admin");
    }

    private static String corpo(String cognome, String extra) {
        return """
                {"kind":"company","firstName":"Mario","lastName":"%s","qualification":"Operaio specializzato",
                 "hourlyCost":28.50,"active":true%s}
                """.formatted(cognome, extra);
    }

    private ResultActions salva(UUID tenant, UUID id, String json) throws Exception {
        return mvc.perform(put("/api/workers/" + id).with(admin(tenant))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    @Test
    void upsertIsIdempotentAndListedByName() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("Rossi", "")).andExpect(status().isOk());
        salva(tenantA, id, corpo("Rossi", "")).andExpect(status().isOk());
        salva(tenantA, UUID.randomUUID(), corpo("Bianchi", "")).andExpect(status().isOk());

        mvc.perform(get("/api/workers").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].lastName").value("Bianchi"))
                .andExpect(jsonPath("$[1].hourlyCost").value(28.5));
    }

    @Test
    void aTenantDoesNotSeeTheWorkersOfAnother() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("Rossi", "")).andExpect(status().isOk());

        mvc.perform(get("/api/workers").with(admin(tenantB)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/workers/" + id).with(admin(tenantB))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/workers/" + id).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/workers/" + id).with(admin(tenantA))).andExpect(status().isOk());
    }

    @Test
    void deleteIsLogicalAndRepeatable() throws Exception {
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("Rossi", "")).andExpect(status().isOk());
        mvc.perform(delete("/api/workers/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/workers/" + id).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/workers").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void siteAndTeamLeaderMustBelongToTheSameCompany() throws Exception {
        UUID mio = cantiere(tenantA);
        UUID altrui = cantiere(tenantB);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + mio + "\"")).andExpect(status().isOk());

        salva(tenantA, UUID.randomUUID(), corpo("Rossi", ",\"siteId\":\"" + mio + "\",\"teamLeaderId\":\"" + capo + "\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteId").value(mio.toString()));
        salva(tenantA, UUID.randomUUID(), corpo("Neri", ",\"siteId\":\"" + altrui + "\""))
                .andExpect(status().isUnprocessableEntity());
        salva(tenantB, UUID.randomUUID(), corpo("Neri", ",\"teamLeaderId\":\"" + capo + "\""))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void inactiveWorkerIsReleasedFromTheSite() throws Exception {
        UUID sito = cantiere(tenantA);
        salva(tenantA, UUID.randomUUID(), """
                {"kind":"company","firstName":"Mario","lastName":"Rossi","hourlyCost":20,"active":false,"siteId":"%s"}
                """.formatted(sito)).andExpect(status().isOk()).andExpect(jsonPath("$.siteId").doesNotExist());
    }

    @Test
    void siteDatesAreStoredCheckedAndClearedOnRelease() throws Exception {
        UUID sito = cantiere(tenantA);
        UUID id = UUID.randomUUID();
        salva(tenantA, id, corpo("Rossi", ",\"siteId\":\"" + sito + "\",\"siteFrom\":\"2026-12-01\",\"siteUntil\":\"2027-03-31\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteFrom").value("2026-12-01"))
                .andExpect(jsonPath("$.siteUntil").value("2027-03-31"));
        salva(tenantA, UUID.randomUUID(), corpo("Neri", ",\"siteId\":\"" + sito + "\",\"siteFrom\":\"2027-03-31\",\"siteUntil\":\"2026-12-01\""))
                .andExpect(status().isBadRequest());
        salva(tenantA, id, corpo("Rossi", ",\"siteFrom\":\"2026-12-01\",\"siteUntil\":\"2027-03-31\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteFrom").doesNotExist())
                .andExpect(jsonPath("$.siteUntil").doesNotExist());
    }

    @Autowired
    PersonaService personaService;

    @Test
    void workerUsersGetAPersonCardOnce() throws Exception {
        boolean prima = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-op", "mario", "Mario", "Rossi",
                "mario@example.com", true, java.util.List.of("operaio"), "admin"));
        boolean seconda = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-op", "mario", "Mario", "Rossi",
                "mario@example.com", true, java.util.List.of("operaio"), "admin"));
        boolean manager = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-man", "anna", "Anna", "Verdi",
                null, true, java.util.List.of("manager"), "admin"));
        boolean capo = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-capo", "gino", "Gino", "Neri",
                null, true, java.util.List.of("caposquadra"), "admin"));
        org.junit.jupiter.api.Assertions.assertTrue(prima);
        org.junit.jupiter.api.Assertions.assertFalse(seconda);
        org.junit.jupiter.api.Assertions.assertFalse(manager);
        boolean sub = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-sub", "ezio", "Ezio", "Bruni",
                null, true, java.util.List.of("subappaltatore"), "admin"));
        org.junit.jupiter.api.Assertions.assertTrue(capo);
        org.junit.jupiter.api.Assertions.assertTrue(sub);
        mvc.perform(get("/api/workers").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[?(@.userId=='u-sub')].kind").value("subcontract"))
                .andExpect(jsonPath("$[?(@.userId=='u-sub')].companyName").value("Bruni Ezio"))
                .andExpect(jsonPath("$[?(@.userId=='u-capo')].teamLeader").value(true))
                .andExpect(jsonPath("$[?(@.userId=='u-op')].qualification").value("Operaio"));
        mvc.perform(get("/api/workers").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void anInvitedUserIsLinkedToTheExistingCardWithTheSameEmail() throws Exception {
        UUID cottimista = UUID.randomUUID();
        salva(tenantA, cottimista, """
                {"kind":"piecework","firstName":"Ugo","lastName":"Gialli","companyName":"Gialli Ugo","hourlyCost":30,
                 "email":"Ugo.Gialli@example.com","active":true}
                """).andExpect(status().isOk());
        // Stessa email in un'altra azienda: non conta.
        salva(tenantB, UUID.randomUUID(), """
                {"kind":"piecework","firstName":"Ugo","lastName":"Gialli","companyName":"Gialli Ugo","hourlyCost":30,
                 "email":"ugo.gialli@example.com","active":true}
                """).andExpect(status().isOk());

        // Allineamento automatico: niente collegamento per email, nasce una scheda nuova (come prima).
        boolean allineato = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-auto", "ugo2", "Ugo",
                "Gialli", "ugo.gialli@example.com", true, java.util.List.of("operaio"), "admin"));
        org.junit.jupiter.api.Assertions.assertTrue(allineato);
        mvc.perform(get("/api/workers/" + cottimista).with(admin(tenantA))).andExpect(jsonPath("$.userId").doesNotExist());

        // Invito: la scheda del cottimista con la stessa email si collega all'utente, senza doppioni.
        boolean invitato = ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-ugo", "ugo", "Ugo",
                "Gialli", "ugo.gialli@example.com", true, java.util.List.of("operaio"), "admin", true));
        org.junit.jupiter.api.Assertions.assertTrue(invitato);
        mvc.perform(get("/api/workers/" + cottimista).with(admin(tenantA)))
                .andExpect(jsonPath("$.userId").value("u-ugo"))
                .andExpect(jsonPath("$.kind").value("piecework"))
                .andExpect(jsonPath("$.hourlyCost").value(30));
        mvc.perform(get("/api/workers").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(2));
        mvc.perform(get("/api/workers").with(admin(tenantB)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].userId").doesNotExist());

        // Due schede libere con la stessa email: nessuna scelta a caso, nasce una scheda nuova.
        for (int i = 0; i < 2; i++) {
            salva(tenantA, UUID.randomUUID(), """
                    {"kind":"subcontract","firstName":"Pio","lastName":"Doppio","companyName":"Edil Sud","hourlyCost":30,
                     "email":"pio@example.com","active":true}
                    """).andExpect(status().isOk());
        }
        ContestoTenant.callAs(tenantA, () -> personaService.creaDaUtente("u-pio", "pio", "Pio", "Doppio",
                "pio@example.com", true, java.util.List.of("operaio"), "admin", true));
        mvc.perform(get("/api/workers").with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.userId=='u-pio')].kind").value("company"));
    }

    @Test
    void subcontractRequiresTheCompanyName() throws Exception {
        String senzaDitta = """
                {"kind":"subcontract","firstName":"Luca","lastName":"Gialli","hourlyCost":30,"active":true}
                """;
        salva(tenantA, UUID.randomUUID(), senzaDitta).andExpect(status().isBadRequest());
        salva(tenantA, UUID.randomUUID(), senzaDitta.replace("\"active\"", "\"companyName\":\"Edil Sud\",\"active\""))
                .andExpect(status().isOk()).andExpect(jsonPath("$.companyName").value("Edil Sud"));
    }

    @Test
    void aUserIsLinkedToOneWorkerOnly() throws Exception {
        salva(tenantA, UUID.randomUUID(), corpo("Rossi", ",\"userId\":\"u-1\"")).andExpect(status().isOk());
        salva(tenantA, UUID.randomUUID(), corpo("Bianchi", ",\"userId\":\"u-1\"")).andExpect(status().isConflict());
    }

    @Test
    void permissionsAreChecked() throws Exception {
        JwtRequestPostProcessor nessuno = JwtDiTest.person(tenantA, "u-x", "X", "x@example.com", "operaio");
        mvc.perform(get("/api/workers").with(nessuno)).andExpect(status().isForbidden());
        mvc.perform(put("/api/workers/" + UUID.randomUUID()).with(nessuno)
                        .contentType(MediaType.APPLICATION_JSON).content(corpo("Rossi", "")))
                .andExpect(status().isForbidden());
    }


    /** La squadra è il caposquadra (ADR 0066): lo mette sul cantiere e ne restituisce l'id. */
    private UUID squadra(UUID tenant, UUID sito, UUID capo) {
        ContestoTenant.runAs(tenant, () -> jdbc.update("UPDATE workers SET site_id = ? WHERE id = ?", sito, capo));
        return capo;
    }

    private int periodiNelloStorico(UUID persona) {
        Integer n = ContestoTenant.callAs(tenantA, () -> jdbc.queryForObject(
                "SELECT count(*) FROM team_leader_history WHERE worker_id = ?", Integer.class, persona));
        return n == null ? 0 : n;
    }

    @Test
    void aPersonUnderATeamLeaderFollowsHimAndGoesBackFreeWhenHeIsRevoked() throws Exception {
        UUID sitoSalvato = cantiere(tenantA);
        UUID sitoSquadra = cantiere(tenantA);
        UUID altro = cantiere(tenantA);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + sitoSquadra + "\""))
                .andExpect(status().isOk());
        UUID mario = UUID.randomUUID();
        salva(tenantA, mario, corpo("Rossi", ",\"siteId\":\"" + sitoSalvato + "\"")).andExpect(status().isOk());

        // Già impegnato su un cantiere: non entra nella squadra di un altro cantiere finché non è rilasciato.
        salva(tenantA, mario, corpo("Rossi", ",\"siteId\":\"" + sitoSalvato + "\",\"teamLeaderId\":\"" + capo + "\""))
                .andExpect(status().isConflict());
        salva(tenantA, mario, corpo("Rossi", "")).andExpect(status().isOk());
        // Sotto il caposquadra prende il suo cantiere, anche se il corpo ne dice un altro.
        salva(tenantA, mario, corpo("Rossi", ",\"siteId\":\"" + altro + "\",\"teamLeaderId\":\"" + capo + "\""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteId").value(sitoSquadra.toString()))
                .andExpect(jsonPath("$.squadId").value(capo.toString()))
                .andExpect(jsonPath("$.squadName").value("Squadra di Mario Verdi"));
        // Il caposquadra è nella sua squadra.
        mvc.perform(get("/api/workers/" + capo).with(admin(tenantA)))
                .andExpect(jsonPath("$.squadId").value(capo.toString()));

        // Il caposquadra non passa direttamente a un altro cantiere: prima va rilasciato.
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + altro + "\""))
                .andExpect(status().isConflict());

        // Revocato: le sue persone tornano libere, sul cantiere dove sono.
        salva(tenantA, capo, corpo("Verdi", ",\"siteId\":\"" + sitoSquadra + "\"")).andExpect(status().isOk());
        mvc.perform(get("/api/workers/" + mario).with(admin(tenantA)))
                .andExpect(jsonPath("$.teamLeaderId").doesNotExist())
                .andExpect(jsonPath("$.squadId").doesNotExist())
                .andExpect(jsonPath("$.siteId").value(sitoSquadra.toString()));

        // Lo storico registra solo i periodi in squadra: uno per Mario, uno da caposquadra per Verdi.
        assertThat(periodiNelloStorico(mario)).isEqualTo(1);
        assertThat(periodiNelloStorico(capo)).isEqualTo(1);
    }

    @Test
    void releasingATeamLeaderBreaksUpTheTeamAndItsPeopleStayOnTheSite() throws Exception {
        UUID sito = cantiere(tenantA);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + sito + "\""))
                .andExpect(status().isOk());
        UUID mario = UUID.randomUUID();
        salva(tenantA, mario, corpo("Rossi", ",\"teamLeaderId\":\"" + capo + "\"")).andExpect(status().isOk());

        // Rilasciato (senza cantiere): resta caposquadra, ma la sua squadra si scioglie.
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true")).andExpect(status().isOk())
                .andExpect(jsonPath("$.siteId").doesNotExist())
                .andExpect(jsonPath("$.teamLeader").value(true));
        mvc.perform(get("/api/workers/" + mario).with(admin(tenantA)))
                .andExpect(jsonPath("$.teamLeaderId").doesNotExist())
                .andExpect(jsonPath("$.squadId").doesNotExist())
                .andExpect(jsonPath("$.siteId").value(sito.toString()));
    }

    @Test
    void onlyCompanyPeopleWhoDoNotLeadATeamGoUnderATeamLeader() throws Exception {
        UUID sito = cantiere(tenantA);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + sito + "\"")).andExpect(status().isOk());
        UUID altroCapo = UUID.randomUUID();
        salva(tenantA, altroCapo, corpo("Gialli", ",\"teamLeader\":true,\"teamLeaderId\":\"" + capo + "\""))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(put("/api/workers/" + UUID.randomUUID()).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"kind":"subcontract","companyName":"Edil Sud","firstName":"Luca","lastName":"Neri",
                         "hourlyCost":20,"active":true,"teamLeaderId":"%s"}
                        """.formatted(capo))).andExpect(status().isUnprocessableEntity());
        UUID semplice = UUID.randomUUID();
        salva(tenantA, semplice, corpo("Bianchi", "")).andExpect(status().isOk());
        salva(tenantA, UUID.randomUUID(), corpo("Blu", ",\"teamLeaderId\":\"" + semplice + "\""))
                .andExpect(status().isUnprocessableEntity());
        // Un caposquadra non attivo non ha una squadra; chi non è della ditta non la guida.
        UUID fermo = UUID.randomUUID();
        salva(tenantA, fermo, corpo("Fermi", ",\"teamLeader\":true,\"active\":false")).andExpect(status().isOk());
        salva(tenantA, UUID.randomUUID(), corpo("Rosa", ",\"teamLeaderId\":\"" + fermo + "\""))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(put("/api/workers/" + UUID.randomUUID()).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"kind":"piecework","companyName":"Rossi","firstName":"Ugo","lastName":"Rossi",
                         "hourlyCost":20,"active":true,"teamLeader":true}
                        """)).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void aRoleWithAssignedDataManagesSquadsOnlyOnItsSites() throws Exception {
        UUID mio = cantiereDi(tenantA, "u-cc");
        UUID altro = cantiereDi(tenantA, "u-altro");
        UUID capoMio = UUID.randomUUID();
        UUID capoAltro = UUID.randomUUID();
        salva(tenantA, capoMio, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + mio + "\"")).andExpect(status().isOk());
        salva(tenantA, capoAltro, corpo("Bianchi", ",\"teamLeader\":true,\"siteId\":\"" + altro + "\""))
                .andExpect(status().isOk());
        UUID libero = UUID.randomUUID();
        salva(tenantA, libero, corpo("Rossi", "")).andExpect(status().isOk());
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, 'u-cc', id FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'",
                tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        JwtRequestPostProcessor cc = JwtDiTest.person(tenantA, "u-cc", "Capocantiere", "cc@example.com",
                "maestranze-elenco:view", "maestranze-elenco:edit");

        // Nella squadra di un altro cantiere no; caposquadra su un altro cantiere no; sul proprio sì.
        mvc.perform(put("/api/workers/" + libero).with(cc).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Rossi", ",\"teamLeaderId\":\"" + capoAltro + "\""))).andExpect(status().isNotFound());
        mvc.perform(put("/api/workers/" + libero).with(cc).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Rossi", ",\"teamLeader\":true,\"siteId\":\"" + altro + "\"")))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/workers/" + libero).with(cc).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Rossi", ",\"teamLeaderId\":\"" + capoMio + "\"")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.siteId").value(mio.toString()));
        // Il caposquadra di un altro cantiere non si revoca da qui.
        mvc.perform(put("/api/workers/" + capoAltro).with(cc).contentType(MediaType.APPLICATION_JSON)
                .content(corpo("Bianchi", ",\"siteId\":\"" + altro + "\""))).andExpect(status().isNotFound());
    }

    @Test
    void deletingATeamLeaderFreesHisPeople() throws Exception {
        UUID sito = cantiere(tenantA);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true,\"siteId\":\"" + sito + "\"")).andExpect(status().isOk());
        UUID mario = UUID.randomUUID();
        salva(tenantA, mario, corpo("Rossi", ",\"teamLeaderId\":\"" + capo + "\"")).andExpect(status().isOk());
        mvc.perform(delete("/api/workers/" + capo).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/workers/" + mario).with(admin(tenantA)))
                .andExpect(jsonPath("$.teamLeaderId").doesNotExist())
                .andExpect(jsonPath("$.siteId").value(sito.toString()));
    }

    @Test
    void theListOfAnotherCompanyNeverShowsMySquads() throws Exception {
        UUID sito = cantiere(tenantA);
        UUID capo = UUID.randomUUID();
        salva(tenantA, capo, corpo("Verdi", ",\"teamLeader\":true")).andExpect(status().isOk());
        squadra(tenantA, sito, capo);
        UUID estraneo = UUID.randomUUID();
        salva(tenantB, estraneo, corpo("Neri", "")).andExpect(status().isOk());
        mvc.perform(get("/api/workers").with(admin(tenantB)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].squadId").doesNotExist());
    }

    private UUID cantiereDi(UUID tenant, String responsabile) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "managerId":"%s","costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8), responsabile))).andExpect(status().isOk());
        return id;
    }

    @Test
    void aRoleWithAssignedDataDoesNotSeeTheNameOfASquadOfAnotherSite() throws Exception {
        UUID mio = cantiereDi(tenantA, "u-cc");
        UUID altro = cantiereDi(tenantA, "u-altro");
        UUID capoMio = UUID.randomUUID();
        UUID capoAltro = UUID.randomUUID();
        salva(tenantA, capoMio, corpo("Verdi", ",\"teamLeader\":true")).andExpect(status().isOk());
        salva(tenantA, capoAltro, corpo("Bianchi", ",\"teamLeader\":true")).andExpect(status().isOk());
        UUID sqMia = squadra(tenantA, mio, capoMio);
        UUID sqAltra = squadra(tenantA, altro, capoAltro);
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, 'u-cc', id FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'",
                tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        JwtRequestPostProcessor cc = JwtDiTest.person(tenantA, "u-cc", "Capocantiere", "cc@example.com",
                "maestranze-elenco:view", "maestranze-elenco:edit");

        // La squadra del proprio cantiere si vede con il nome; quella di un altro cantiere solo come «in squadra».
        mvc.perform(get("/api/workers").with(cc))
                .andExpect(jsonPath("$[?(@.lastName=='Verdi')].squadName").value("Squadra di Mario Verdi"))
                .andExpect(jsonPath("$[?(@.lastName=='Bianchi')].squadId").value(sqAltra.toString()))
                .andExpect(jsonPath("$[?(@.lastName=='Bianchi')].squadName",
                        org.hamcrest.Matchers.contains(org.hamcrest.Matchers.nullValue())));
        mvc.perform(get("/api/workers/" + capoAltro).with(cc))
                .andExpect(jsonPath("$.squadId").value(sqAltra.toString()))
                .andExpect(jsonPath("$.squadName").doesNotExist());
        mvc.perform(get("/api/workers/" + capoMio).with(cc))
                .andExpect(jsonPath("$.squadId").value(sqMia.toString()))
                .andExpect(jsonPath("$.squadName").value("Squadra di Mario Verdi"));
        // L'amministratore (ambito «tutti») le vede tutte.
        mvc.perform(get("/api/workers/" + capoAltro).with(admin(tenantA)))
                .andExpect(jsonPath("$.squadName").value("Squadra di Mario Bianchi"));
    }
}
