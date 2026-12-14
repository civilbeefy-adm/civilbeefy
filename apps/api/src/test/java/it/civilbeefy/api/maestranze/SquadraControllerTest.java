package it.civilbeefy.api.maestranze;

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

/** Squadre di cantiere: isolamento tra tenant, una squadra al giorno, cantiere fisso, solo personale della ditta (voce 1.12m). */
@AutoConfigureMockMvc
class SquadraControllerTest extends TestIntegrazioneBase {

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

    private ResultActions persona(UUID tenant, UUID id, String cognome, String kind, boolean capo) throws Exception {
        return mvc.perform(put("/api/workers/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"kind":"%s","firstName":"Mario","lastName":"%s","companyName":"Ditta Srl","hourlyCost":20,
                         "active":true,"teamLeader":%s}
                        """.formatted(kind, cognome, capo)));
    }

    private UUID capo(UUID tenant, String cognome) throws Exception {
        UUID id = UUID.randomUUID();
        persona(tenant, id, cognome, "company", true).andExpect(status().isOk());
        return id;
    }

    private UUID cantiere(UUID tenant) throws Exception {
        UUID id = UUID.randomUUID();
        mvc.perform(put("/api/sites/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON).content("""
                {"dati":{"code":"C-%s","name":"Ponte","amount":0,"bidCost":0,"status":"running","progress":0,
                 "costsManual":0,"invoicedManual":0,"collectedManual":0,"thresholds":{}}}
                """.formatted(id.toString().substring(0, 8)))).andExpect(status().isOk());
        return id;
    }

    private ResultActions squadra(UUID tenant, UUID id, UUID site, UUID capo) throws Exception {
        return mvc.perform(put("/api/squads/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"siteId\":\"%s\",\"name\":\"Squadra Rossi\",\"leaderId\":%s,\"active\":true}"
                        .formatted(site, capo == null ? "null" : "\"" + capo + "\"")));
    }

    private ResultActions membro(UUID tenant, UUID id, UUID squadra, UUID persona, String dal, String al, String ruolo)
            throws Exception {
        return mvc.perform(put("/api/squad-members/" + id).with(admin(tenant)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"squadId\":\"%s\",\"workerId\":\"%s\",\"validFrom\":\"%s\",\"validUntil\":%s,\"role\":\"%s\"}"
                        .formatted(squadra, persona, dal, al == null ? "null" : "\"" + al + "\"", ruolo)));
    }

    @Test
    void upsertIsIdempotentAndTheLeaderBecomesAMember() throws Exception {
        UUID site = cantiere(tenantA);
        UUID capo = capo(tenantA, "Rossi");
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Squadra Rossi"));
        squadra(tenantA, sq, site, capo).andExpect(status().isOk());

        mvc.perform(get("/api/squads").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/squad-members").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].role").value("leader"))
                .andExpect(jsonPath("$[0].workerId").value(capo.toString()));
    }

    @Test
    void aTenantDoesNotSeeOrTouchTheSquadsOfAnother() throws Exception {
        UUID site = cantiere(tenantA);
        UUID capo = capo(tenantA, "Rossi");
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo).andExpect(status().isOk());

        mvc.perform(get("/api/squads").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/squad-members").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(delete("/api/squads/" + sq).with(admin(tenantB))).andExpect(status().isNoContent());
        mvc.perform(get("/api/squads").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(1));
        // cantiere e caposquadra di un'altra azienda non valgono
        UUID capoB = capo(tenantB, "Verdi");
        squadra(tenantA, UUID.randomUUID(), site, capoB).andExpect(status().isUnprocessableEntity());
        squadra(tenantB, UUID.randomUUID(), site, capoB).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void aSquadDoesNotChangeSite() throws Exception {
        UUID site = cantiere(tenantA);
        UUID capo = capo(tenantA, "Rossi");
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo).andExpect(status().isOk());
        squadra(tenantA, sq, cantiere(tenantA), capo).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void theLeaderMustBeATeamLeaderOfTheCompany() throws Exception {
        UUID site = cantiere(tenantA);
        UUID operaio = UUID.randomUUID();
        persona(tenantA, operaio, "Neri", "company", false).andExpect(status().isOk());
        UUID sub = UUID.randomUUID();
        persona(tenantA, sub, "Gialli", "subcontract", true).andExpect(status().isOk());
        squadra(tenantA, UUID.randomUUID(), site, operaio).andExpect(status().isUnprocessableEntity());
        squadra(tenantA, UUID.randomUUID(), site, sub).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void aPersonIsInOneSquadPerDay() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq1 = UUID.randomUUID();
        UUID sq2 = UUID.randomUUID();
        squadra(tenantA, sq1, site, capo(tenantA, "Rossi")).andExpect(status().isOk());
        squadra(tenantA, sq2, site, capo(tenantA, "Bianchi")).andExpect(status().isOk());
        UUID p = UUID.randomUUID();
        persona(tenantA, p, "Neri", "company", false).andExpect(status().isOk());

        UUID m1 = UUID.randomUUID();
        membro(tenantA, m1, sq1, p, "2026-01-01", "2026-01-31", "worker").andExpect(status().isOk());
        membro(tenantA, m1, sq1, p, "2026-01-01", "2026-01-31", "worker").andExpect(status().isOk()); // idempotente
        // si sovrappone: no
        membro(tenantA, UUID.randomUUID(), sq2, p, "2026-01-31", null, "worker").andExpect(status().isConflict());
        // il giorno dopo la fine: sì (storico, cambio squadra)
        membro(tenantA, UUID.randomUUID(), sq2, p, "2026-02-01", null, "worker").andExpect(status().isOk());
    }

    @Test
    void onlyCompanyStaffJoinsASquad() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo(tenantA, "Rossi")).andExpect(status().isOk());
        UUID cottimista = UUID.randomUUID();
        persona(tenantA, cottimista, "Gialli", "piecework", false).andExpect(status().isOk());
        membro(tenantA, UUID.randomUUID(), sq, cottimista, "2026-01-01", null, "worker")
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void theLeaderRoleBelongsToTheSquadLeaderOnly() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo(tenantA, "Rossi")).andExpect(status().isOk());
        UUID p = UUID.randomUUID();
        persona(tenantA, p, "Neri", "company", false).andExpect(status().isOk());
        membro(tenantA, UUID.randomUUID(), sq, p, "2026-01-01", null, "leader").andExpect(status().isUnprocessableEntity());
    }

    @Test
    void changingTheLeaderKeepsTheHistory() throws Exception {
        UUID site = cantiere(tenantA);
        UUID vecchio = capo(tenantA, "Rossi");
        UUID nuovo = capo(tenantA, "Bianchi");
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, vecchio).andExpect(status().isOk());
        squadra(tenantA, sq, site, nuovo).andExpect(status().isOk());

        // il vecchio capo era entrato oggi: il suo periodo non ha giorni e sparisce; il nuovo è caposquadra
        mvc.perform(get("/api/squad-members").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].workerId").value(nuovo.toString()))
                .andExpect(jsonPath("$[0].role").value("leader"));
    }

    @Test
    void deleteIsLogicalRepeatableAndRemovesTheMembers() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, capo(tenantA, "Rossi")).andExpect(status().isOk());
        mvc.perform(delete("/api/squads/" + sq).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(delete("/api/squads/" + sq).with(admin(tenantA))).andExpect(status().isNoContent());
        mvc.perform(get("/api/squads").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/squad-members").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void withoutThePermissionThereIsNoAccess() throws Exception {
        mvc.perform(get("/api/squads").with(JwtDiTest.person(tenantA, "u-senza-ruoli", "Nessuno", "n@example.com", "operaio")))
                .andExpect(status().isForbidden());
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
    void aRoleWithAssignedDataSeesOnlyTheSquadsOfItsSites() throws Exception {
        UUID mio = cantiereDi(tenantA, "u-cc");
        UUID altro = cantiereDi(tenantA, "u-altro");
        UUID sqMia = UUID.randomUUID();
        UUID sqAltra = UUID.randomUUID();
        squadra(tenantA, sqMia, mio, capo(tenantA, "Rossi")).andExpect(status().isOk());
        squadra(tenantA, sqAltra, altro, capo(tenantA, "Bianchi")).andExpect(status().isOk());
        UUID operaio = UUID.randomUUID();
        persona(tenantA, operaio, "Neri", "company", false).andExpect(status().isOk());
        UUID membroAltrui = UUID.randomUUID();
        membro(tenantA, membroAltrui, sqAltra, operaio, "2026-01-01", null, "worker").andExpect(status().isOk());

        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, 'u-cc', id FROM tenant_roles WHERE tenant_id = ? AND code = 'capocantiere'",
                tenantA));
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        JwtRequestPostProcessor cc = JwtDiTest.person(tenantA, "u-cc", "Capocantiere", "cc@example.com",
                "maestranze-elenco:view", "maestranze-elenco:edit");

        mvc.perform(get("/api/squads").with(cc)).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(sqMia.toString()));
        mvc.perform(get("/api/squad-members").with(cc)).andExpect(jsonPath("$.length()").value(1));
        // La squadra di un cantiere fuori ambito non si modifica, non si crea né si cancella.
        mvc.perform(put("/api/squads/" + sqAltra).with(cc).contentType(MediaType.APPLICATION_JSON).content(
                "{\"siteId\":\"%s\",\"name\":\"X\",\"leaderId\":\"%s\",\"active\":true}".formatted(altro,
                        UUID.randomUUID()))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/squads/" + sqAltra).with(cc)).andExpect(status().isNoContent());
        mvc.perform(get("/api/squads").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(2));
        // Né si sposta nel proprio cantiere un'appartenenza che sta in una squadra fuori ambito, né la si cancella.
        mvc.perform(put("/api/squad-members/" + membroAltrui).with(cc).contentType(MediaType.APPLICATION_JSON).content(
                "{\"squadId\":\"%s\",\"workerId\":\"%s\",\"validFrom\":\"2026-01-01\",\"validUntil\":null,\"role\":\"worker\"}"
                        .formatted(sqMia, operaio))).andExpect(status().isNotFound());
        mvc.perform(delete("/api/squad-members/" + membroAltrui).with(cc)).andExpect(status().isNoContent());
        mvc.perform(get("/api/squad-members").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(3));
    }

    @Test
    void deactivatingASquadFreesItsMembersForANewOne() throws Exception {
        UUID site = cantiere(tenantA);
        UUID vecchia = UUID.randomUUID();
        UUID nuova = UUID.randomUUID();
        UUID capoVecchio = capo(tenantA, "Rossi");
        squadra(tenantA, vecchia, site, capoVecchio).andExpect(status().isOk());
        squadra(tenantA, nuova, site, capo(tenantA, "Bianchi")).andExpect(status().isOk());
        UUID p = UUID.randomUUID();
        persona(tenantA, p, "Neri", "company", false).andExpect(status().isOk());
        membro(tenantA, UUID.randomUUID(), vecchia, p, "2026-01-01", null, "worker").andExpect(status().isOk());
        // Finché la vecchia squadra è attiva, Neri non può stare anche nella nuova.
        membro(tenantA, UUID.randomUUID(), nuova, p, "2099-01-01", null, "worker").andExpect(status().isConflict());

        mvc.perform(put("/api/squads/" + vecchia).with(admin(tenantA)).contentType(MediaType.APPLICATION_JSON).content(
                "{\"siteId\":\"%s\",\"name\":\"Squadra Rossi\",\"leaderId\":\"%s\",\"active\":false}"
                        .formatted(site, capoVecchio))).andExpect(status().isOk());

        // Disattivata, i periodi aperti sono chiusi (ieri) e Neri entra nella squadra nuova.
        mvc.perform(get("/api/squad-members").with(admin(tenantA)))
                .andExpect(jsonPath("$[?(@.workerId == '%s')].validUntil".formatted(p)).isNotEmpty());
        membro(tenantA, UUID.randomUUID(), nuova, p, "2099-01-01", null, "worker").andExpect(status().isOk());
    }

    @Test
    void aSquadIsBornWithoutALeaderAndHasOneSetLater() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        // Nasce senza caposquadra: nessun membro, la squadra esiste.
        squadra(tenantA, sq, site, null).andExpect(status().isOk()).andExpect(jsonPath("$.leaderId").doesNotExist());
        mvc.perform(get("/api/squad-members").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));

        // Si aggiunge un operaio e poi si sceglie chi la guida: se era già in squadra diventa caposquadra, senza doppioni.
        UUID capoDopo = capo(tenantA, "Verdi");
        UUID periodo = UUID.randomUUID();
        membro(tenantA, periodo, sq, capoDopo, "2026-01-01", null, "worker").andExpect(status().isOk());
        squadra(tenantA, sq, site, capoDopo).andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderId").value(capoDopo.toString()));
        mvc.perform(get("/api/squad-members").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(periodo.toString()))
                .andExpect(jsonPath("$[0].role").value("leader"));
    }

    @Test
    void aLeaderlessSquadAcceptsWorkersButNoLeaderRole() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        squadra(tenantA, sq, site, null).andExpect(status().isOk());
        UUID p = UUID.randomUUID();
        persona(tenantA, p, "Neri", "company", false).andExpect(status().isOk());
        membro(tenantA, UUID.randomUUID(), sq, p, "2026-01-01", null, "worker").andExpect(status().isOk());
        // Il ruolo «leader» è solo del caposquadra della squadra: senza, nessuno lo ha.
        UUID q = UUID.randomUUID();
        persona(tenantA, q, "Gialli", "company", true).andExpect(status().isOk());
        membro(tenantA, UUID.randomUUID(), sq, q, "2026-01-01", null, "leader")
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void takingTheLeaderAwayMovesHimOutOfTheSquad() throws Exception {
        UUID site = cantiere(tenantA);
        UUID sq = UUID.randomUUID();
        UUID capo = capo(tenantA, "Rossi");
        squadra(tenantA, sq, site, capo).andExpect(status().isOk());
        squadra(tenantA, sq, site, null).andExpect(status().isOk());
        // Era entrato oggi: senza caposquadra il suo periodo non ha giorni e sparisce.
        mvc.perform(get("/api/squad-members").with(admin(tenantA))).andExpect(jsonPath("$.length()").value(0));
        // E un caposquadra inesistente o non valido resta rifiutato.
        squadra(tenantA, sq, site, UUID.randomUUID()).andExpect(status().isUnprocessableEntity());
    }
}
