package it.civilbeefy.api.cruscotto;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Set;
import java.util.UUID;

import com.jayway.jsonpath.JsonPath;
import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.JwtDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.condiviso.CalendarioLavorativo;
import it.civilbeefy.api.condiviso.CostoNoleggio;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Dashboard con i numeri veri (voce 1.8d): conteggi di «Operativa di oggi», rapportini, presenze, scadenze,
 * segnalazioni, semaforo, numeri e costi operativi; permessi dei blocchi, costi solo a chi li vede, ambito dei
 * cantieri assegnati, isolamento tra aziende.
 */
@AutoConfigureMockMvc
class CruscottoControllerTest extends TestIntegrazioneBase {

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
    UUID s1;
    UUID s2;
    LocalDate oggi;

    @BeforeEach
    void setUp() {
        oggi = LocalDate.now(ZoneId.of("Europe/Rome"));
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        for (UUID t : new UUID[] { tenantA, tenantB }) {
            ContestoTenant.runAs(t, () -> ruoli.assicuraRuoli(t));
            assegna(t, "u-admin", "admin");
        }
        // Il capocantiere vede solo i cantieri di cui è responsabile.
        ContestoTenant.runAs(tenantA, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'capocantiere'", tenantA));
        assegna(tenantA, "u-cc", "capocantiere");
        assegna(tenantA, "u-mario", "operaio");

        s1 = UUID.randomUUID();
        s2 = UUID.randomUUID();
        UUID w1 = UUID.randomUUID();
        UUID w2 = UUID.randomUUID();
        UUID materiale = UUID.randomUUID();
        UUID escavatore = UUID.randomUUID();
        UUID ddt = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> {
            jdbc.update("""
                    INSERT INTO sites (id, tenant_id, code, name, amount, bid_cost, costs_manual, invoiced_manual,
                                       progress, status, manager_id)
                    VALUES (?, ?, 'C1', 'Ponte sul fiume', 1000000, 800000, 500000, 200000, 50, 'running', 'u-cc'),
                           (?, ?, 'C2', 'Scuola', 500000, 400000, 0, 0, 10, 'running', 'u-altro')
                    """, s1, tenantA, s2, tenantA);
            jdbc.update("""
                    INSERT INTO workers (id, tenant_id, kind, first_name, last_name, hourly_cost, user_id, site_id)
                    VALUES (?, ?, 'company', 'Mario', 'Rossi', 30, 'u-mario', ?),
                           (?, ?, 'subcontract', 'Luca', 'Bianchi', 25, NULL, ?)
                    """, w1, tenantA, s1, w2, tenantA, s2);
            // Mario: 8 ore inviate oggi su C1, da confermare. Luca: 4 ore scritte dal capocantiere su C2.
            jdbc.update("""
                    INSERT INTO work_hours (id, tenant_id, worker_id, site_id, work_date, worker_hours, worker_sent_at)
                    VALUES (?, ?, ?, ?, ?, 8, now())
                    """, UUID.randomUUID(), tenantA, w1, s1, oggi);
            jdbc.update("""
                    INSERT INTO work_hours (id, tenant_id, worker_id, site_id, work_date, manager_hours, confirmed_at)
                    VALUES (?, ?, ?, ?, ?, 4, now())
                    """, UUID.randomUUID(), tenantA, w2, s2, oggi);
            jdbc.update("INSERT INTO delivery_notes (id, tenant_id, site_id, uploaded_by, status) VALUES (?, ?, ?, 'u-cc', 'to_review')",
                    ddt, tenantA, s1);
            jdbc.update("INSERT INTO materials (id, tenant_id, name, unit, unit_cost) VALUES (?, ?, 'Cemento', 'q', 10)",
                    materiale, tenantA);
            jdbc.update("""
                    INSERT INTO material_movements (id, tenant_id, site_id, material_id, kind, quantity, movement_date)
                    VALUES (?, ?, ?, ?, 'in', 5, ?)
                    """, UUID.randomUUID(), tenantA, s1, materiale, oggi);
            // Parco: escavatore con revisione tra 5 giorni, caricato su C1. Noleggi: uno su C1, uno su C2.
            jdbc.update("INSERT INTO equipment (id, tenant_id, name, origin, detailed, inspection_due) VALUES (?, ?, 'Escavatore', 'owned', true, ?)",
                    escavatore, tenantA, oggi.plusDays(5));
            jdbc.update("INSERT INTO equipment_assignments (id, tenant_id, equipment_id, site_id, quantity) VALUES (?, ?, ?, ?, 1)",
                    UUID.randomUUID(), tenantA, escavatore, s1);
            jdbc.update("""
                    INSERT INTO equipment (id, tenant_id, name, origin, site_id, rental_from, rental_to, rental_rate,
                                           rental_rate_unit)
                    VALUES (?, ?, 'Gru', 'rented', ?, ?, ?, 100, 'day'), (?, ?, 'Ponteggio', 'rented', ?, ?, ?, 300, 'month')
                    """, UUID.randomUUID(), tenantA, s1, oggi, oggi.plusDays(10),
                    UUID.randomUUID(), tenantA, s2, oggi, oggi.plusDays(3));
            jdbc.update("""
                    INSERT INTO equipment_reports (id, tenant_id, equipment_id, site_id, kind, description, reported_by)
                    VALUES (?, ?, ?, ?, 'fault', 'Perdita olio', 'u-mario')
                    """, UUID.randomUUID(), tenantA, escavatore, s1);
            jdbc.update("""
                    INSERT INTO todo_tasks (id, tenant_id, site_id, title, due_date, assignee_workers, stage)
                    VALUES (?, ?, ?, 'Pulire il piazzale', ?, ?::jsonb, 'assigned')
                    """, UUID.randomUUID(), tenantA, s1, oggi.minusDays(1), "[\"" + w1 + "\"]");
            jdbc.update("""
                    INSERT INTO daily_reports (id, tenant_id, site_id, report_date, status)
                    VALUES (?, ?, ?, ?, 'open'), (?, ?, ?, ?, 'closed')
                    """, UUID.randomUUID(), tenantA, s1, oggi.minusDays(1), UUID.randomUUID(), tenantA, s1, oggi);
        });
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

    private JwtRequestPostProcessor capocantiere(String... altri) {
        String[] base = { "maestranze-personale:view", "materiali-ddt:view", "attrezzature-segnalazioni:edit",
                "rapportini-lista:view", "rapportini-giorno:view", "attrezzature-inventario:view",
                "cantieri-elenco:view" };
        String[] tutti = java.util.stream.Stream.concat(java.util.Arrays.stream(base), java.util.Arrays.stream(altri))
                .toArray(String[]::new);
        return JwtDiTest.person(tenantA, "u-cc", "Carla Capo", "cc@example.com", tutti);
    }

    private JwtRequestPostProcessor operaio() {
        return JwtDiTest.person(tenantA, "u-mario", "Mario Rossi", "m@example.com", "maestranze-ore:view",
                "maestranze-ore:edit", "cantieri-elenco:view", "attrezzature-segnalazioni:view");
    }

    @Test
    void ownerSeesEverythingOfTheCompany() throws Exception {
        mvc.perform(get("/api/dashboard/today").with(admin(tenantA))).andExpect(status().isOk())
                .andExpect(jsonPath("$.hoursToConfirm").value(1))
                .andExpect(jsonPath("$.deliveryNotesToReview").value(1))
                .andExpect(jsonPath("$.openReports").value(1))
                .andExpect(jsonPath("$.tasksOpen").value(1))
                .andExpect(jsonPath("$.reportsNotClosed").value(1));
        mvc.perform(get("/api/dashboard/daily-reports-today").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].siteName").value("Ponte sul fiume"))
                .andExpect(jsonPath("$[0].status").value("closed"))
                .andExpect(jsonPath("$[0].people").value(1))
                .andExpect(jsonPath("$[0].hours").value(8.0))
                .andExpect(jsonPath("$[1].status").value("missing"));
        mvc.perform(get("/api/dashboard/attendance").with(admin(tenantA)))
                .andExpect(jsonPath("$.peopleToday").value(2))
                .andExpect(jsonPath("$.hoursToday").value(12.0))
                .andExpect(jsonPath("$.weeks.length()").value(8))
                .andExpect(jsonPath("$.weeks[7].people").value(2));
        mvc.perform(get("/api/dashboard/deadlines").with(admin(tenantA)))
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].kind").value("rental_end"))
                .andExpect(jsonPath("$[0].days").value(3));
        mvc.perform(get("/api/dashboard/equipment-reports").with(admin(tenantA)))
                .andExpect(jsonPath("$.open").value(1)).andExpect(jsonPath("$.faults").value(1))
                .andExpect(jsonPath("$.latest[0].equipmentName").value("Escavatore"));
        // Semaforo (voce 1.8e): i costi sono quelli industriali della Contabilità, non i 500.000 € a mano della scheda,
        // quindi il Ponte (costo di gara 800.000 €, al 50%) è ben sotto l'atteso.
        mvc.perform(get("/api/dashboard/sites-status").with(admin(tenantA)))
                .andExpect(jsonPath("$.costSource").value("industrial"))
                .andExpect(jsonPath("$.sites[0].name").value("Ponte sul fiume"))
                .andExpect(jsonPath("$.sites[0].costSource").value("industrial"))
                .andExpect(jsonPath("$.sites[0].costLevel").value("ok"))
                .andExpect(jsonPath("$.sites[0].costs").value(costiIndustriali(s1)));
        mvc.perform(get("/api/dashboard/numbers").with(admin(tenantA)))
                .andExpect(jsonPath("$.amount").value(1500000.0))
                .andExpect(jsonPath("$.invoiced").value(200000.0))
                .andExpect(jsonPath("$.portfolio").value(1300000.0))
                .andExpect(jsonPath("$.progress").value(37))
                .andExpect(jsonPath("$.peopleToday").value(2))
                .andExpect(jsonPath("$.invoicedSource").value("manual"));
        // 8 h × 30 + 4 h × 25 (subappalto) + 5 q × 10 + oggi di gru (100 €/giorno) e di ponteggio (300 €/mese), che
        // contano solo se oggi è un giorno lavorativo del calendario (voce 1.16f): lo stesso calcolo dell'API.
        BigDecimal gru = CostoNoleggio.costo(BigDecimal.valueOf(100), "day", oggi, oggi, CalendarioLavorativo.PREDEFINITO);
        BigDecimal ponteggio = CostoNoleggio.costo(BigDecimal.valueOf(300), "month", oggi, oggi,
                CalendarioLavorativo.PREDEFINITO);
        double noleggi = gru.add(ponteggio).setScale(2, RoundingMode.HALF_UP).doubleValue();
        double totale = BigDecimal.valueOf(390).add(gru).add(ponteggio).setScale(2, RoundingMode.HALF_UP).doubleValue();
        mvc.perform(get("/api/dashboard/operating-costs").with(admin(tenantA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(totale))
                .andExpect(jsonPath("$.categories[0].total").value(240.0))
                .andExpect(jsonPath("$.categories[1].total").value(100.0))
                .andExpect(jsonPath("$.categories[2].total").value(50.0))
                .andExpect(jsonPath("$.categories[3].total").value(noleggi))
                .andExpect(jsonPath("$.categories[4].available").value(false))
                .andExpect(jsonPath("$.categories[4].total").isEmpty())
                .andExpect(jsonPath("$.months.length()").value(12))
                .andExpect(jsonPath("$.months[11].total").value(totale))
                .andExpect(jsonPath("$.sites[0].name").value("Ponte sul fiume"))
                .andExpect(jsonPath("$.sites[0].total").value(
                        BigDecimal.valueOf(290).add(gru).setScale(2, RoundingMode.HALF_UP).doubleValue()));
    }

    /** Il totale della pagina Costi industriali della Contabilità per il cantiere: lo stesso che usa il semaforo. */
    private double costiIndustriali(UUID cantiere) throws Exception {
        String corpo = mvc.perform(get("/api/accounting/industrial-costs?siteId=" + cantiere).with(admin(tenantA)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        double totale = ((Number) JsonPath.read(corpo, "$.total")).doubleValue();
        org.junit.jupiter.api.Assertions.assertTrue(totale > 0, "il cantiere ha costi registrati");
        return totale;
    }

    @Test
    void aSiteWithoutRecordedCostsKeepsTheManualCostInTheTrafficLight() throws Exception {
        UUID s3 = UUID.randomUUID();
        ContestoTenant.runAs(tenantA, () -> jdbc.update("""
                INSERT INTO sites (id, tenant_id, code, name, amount, bid_cost, costs_manual, progress, status)
                VALUES (?, ?, 'C3', 'Viadotto', 100000, 80000, 60000, 50, 'running')
                """, s3, tenantA));
        // Atteso 40.000 € al 50%: 60.000 € a mano sono il 50% in più, quindi critico.
        mvc.perform(get("/api/dashboard/sites-status").with(admin(tenantA)))
                .andExpect(jsonPath("$.costSource").value("mixed"))
                .andExpect(jsonPath("$.sites[2].name").value("Viadotto"))
                .andExpect(jsonPath("$.sites[2].costSource").value("manual"))
                .andExpect(jsonPath("$.sites[2].costs").value(60000.0))
                .andExpect(jsonPath("$.sites[2].costDeviation").value(50.0))
                .andExpect(jsonPath("$.sites[2].costLevel").value("critico"));
    }

    @Test
    void invoicedAndCollectedComeFromTheIssuedInvoices() throws Exception {
        // Sul Ponte due fatture (una incassata, una scaduta e non incassata), un SAL che non conta come fatturato e
        // una fattura cancellata; la Scuola non ha fatture e resta con il fatturato a mano (0).
        ContestoTenant.runAs(tenantA, () -> jdbc.update("""
                INSERT INTO active_documents (id, tenant_id, site_id, kind, number, doc_date, amount, due_date,
                                              collected, collected_on, deleted_at)
                VALUES (?, ?, ?, 'invoice', 'F1', ?, 300000, ?, true, ?, NULL),
                       (?, ?, ?, 'invoice', 'F2', ?, 100000, ?, false, NULL, NULL),
                       (?, ?, ?, 'sal', 'SAL 1', ?, 450000, NULL, false, NULL, NULL),
                       (?, ?, ?, 'invoice', 'F3', ?, 999999, NULL, false, NULL, now())
                """, UUID.randomUUID(), tenantA, s1, oggi.minusDays(60), oggi.minusDays(30), oggi.minusDays(20),
                UUID.randomUUID(), tenantA, s1, oggi.minusDays(40), oggi.minusDays(1),
                UUID.randomUUID(), tenantA, s1, oggi.minusDays(70),
                UUID.randomUUID(), tenantA, s1, oggi.minusDays(10)));
        mvc.perform(get("/api/dashboard/numbers").with(admin(tenantA)))
                .andExpect(jsonPath("$.invoicedSource").value("mixed"))
                .andExpect(jsonPath("$.invoiced").value(400000.0))
                .andExpect(jsonPath("$.portfolio").value(1100000.0))
                .andExpect(jsonPath("$.collected").value(300000.0))
                .andExpect(jsonPath("$.toCollect").value(100000.0))
                .andExpect(jsonPath("$.overdue").value(100000.0))
                .andExpect(jsonPath("$.sites[0].invoicedSource").value("accounting"))
                .andExpect(jsonPath("$.sites[0].invoiced").value(400000.0))
                .andExpect(jsonPath("$.sites[0].collected").value(300000.0))
                .andExpect(jsonPath("$.sites[1].invoicedSource").value("manual"))
                .andExpect(jsonPath("$.sites[1].collected").isEmpty());
        // Un'altra azienda non vede le fatture.
        mvc.perform(get("/api/dashboard/numbers").with(admin(tenantB)))
                .andExpect(jsonPath("$.invoiced").value(0.0)).andExpect(jsonPath("$.collected").isEmpty());
    }

    @Test
    void anotherCompanySeesNothing() throws Exception {
        mvc.perform(get("/api/dashboard/today").with(admin(tenantB)))
                .andExpect(jsonPath("$.hoursToConfirm").value(0))
                .andExpect(jsonPath("$.deliveryNotesToReview").value(0))
                .andExpect(jsonPath("$.openReports").value(0))
                .andExpect(jsonPath("$.tasksOpen").value(0));
        mvc.perform(get("/api/dashboard/daily-reports-today").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/dashboard/deadlines").with(admin(tenantB))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/dashboard/sites-status").with(admin(tenantB))).andExpect(jsonPath("$.sites.length()").value(0));
        mvc.perform(get("/api/dashboard/numbers").with(admin(tenantB))).andExpect(jsonPath("$.amount").value(0.0));
        mvc.perform(get("/api/dashboard/operating-costs").with(admin(tenantB))).andExpect(jsonPath("$.total").value(0.0))
                .andExpect(jsonPath("$.sites.length()").value(0));
        mvc.perform(get("/api/dashboard/attendance").with(admin(tenantB))).andExpect(jsonPath("$.peopleToday").value(0));
    }

    @Test
    void siteManagerWithAssignedScopeSeesOnlyOwnSitesAndNoMoney() throws Exception {
        mvc.perform(get("/api/dashboard/daily-reports-today").with(capocantiere()))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].siteName").value("Ponte sul fiume"));
        mvc.perform(get("/api/dashboard/attendance").with(capocantiere()))
                .andExpect(jsonPath("$.peopleToday").value(1)).andExpect(jsonPath("$.hoursToday").value(8.0));
        // Revisione dell'escavatore caricato su C1 e fine noleggio della gru: non il ponteggio di C2.
        mvc.perform(get("/api/dashboard/deadlines").with(capocantiere())).andExpect(jsonPath("$.length()").value(2));
        // Semaforo: livelli sì, numeri dei costi no.
        mvc.perform(get("/api/dashboard/sites-status").with(capocantiere()))
                .andExpect(jsonPath("$.sites.length()").value(1))
                .andExpect(jsonPath("$.sites[0].level").exists())
                .andExpect(jsonPath("$.sites[0].costLevel").isEmpty())
                .andExpect(jsonPath("$.sites[0].costDeviation").isEmpty())
                .andExpect(jsonPath("$.sites[0].costs").isEmpty())
                .andExpect(jsonPath("$.sites[0].bidCost").isEmpty());
        mvc.perform(get("/api/dashboard/numbers").with(capocantiere())).andExpect(status().isForbidden());
        mvc.perform(get("/api/dashboard/operating-costs").with(capocantiere())).andExpect(status().isForbidden());
        // Con i permessi di Numeri e Costi, comunque solo il suo cantiere.
        mvc.perform(get("/api/dashboard/numbers").with(capocantiere("home-numeri:view")))
                .andExpect(jsonPath("$.amount").value(1000000.0)).andExpect(jsonPath("$.sites.length()").value(1));
        // 8 h × 30 + 5 q × 10 su C1, più la gru di oggi solo se è un giorno lavorativo (di sabato e domenica no).
        BigDecimal gru = CostoNoleggio.costo(BigDecimal.valueOf(100), "day", oggi, oggi, CalendarioLavorativo.PREDEFINITO);
        mvc.perform(get("/api/dashboard/operating-costs").with(capocantiere("home-costi:view")))
                .andExpect(jsonPath("$.total").value(BigDecimal.valueOf(290).add(gru)
                        .setScale(2, RoundingMode.HALF_UP).doubleValue()));
    }

    @Test
    void workerSeesOnlyOwnTasksAndHours() throws Exception {
        mvc.perform(get("/api/dashboard/today").with(operaio())).andExpect(status().isOk())
                .andExpect(jsonPath("$.myTasksOpen").value(1))
                .andExpect(jsonPath("$.myHoursToSend").value(false))
                .andExpect(jsonPath("$.hoursToConfirm").isEmpty())
                .andExpect(jsonPath("$.deliveryNotesToReview").isEmpty())
                .andExpect(jsonPath("$.openReports").isEmpty())
                .andExpect(jsonPath("$.tasksOpen").isEmpty())
                .andExpect(jsonPath("$.reportsNotClosed").isEmpty());
        for (String blocco : new String[] { "daily-reports-today", "attendance", "deadlines", "equipment-reports",
                "numbers", "operating-costs" }) {
            mvc.perform(get("/api/dashboard/" + blocco).with(operaio())).andExpect(status().isForbidden());
        }
        // Il semaforo (se un'azienda lo concede) non porta mai i costi senza home-costi:view.
        mvc.perform(get("/api/dashboard/sites-status").with(operaio())).andExpect(status().isOk())
                .andExpect(jsonPath("$.sites[0].costs").isEmpty());
    }

    @Test
    void invalidPeriodIsRejected() throws Exception {
        mvc.perform(get("/api/dashboard/operating-costs?from=2026-05-01&to=2026-04-01").with(admin(tenantA)))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/dashboard/operating-costs?from=2024-01-01&to=2026-04-01").with(admin(tenantA)))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/dashboard/operating-costs?from=2026-01-01&to=2026-01-31").with(admin(tenantA)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.months.length()").value(12));
    }

    @Test
    void anonymousIsRejected() throws Exception {
        mvc.perform(get("/api/dashboard/today")).andExpect(status().isUnauthorized());
    }
}
