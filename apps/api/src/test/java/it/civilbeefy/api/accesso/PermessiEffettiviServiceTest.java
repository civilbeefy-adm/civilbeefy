package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.DatiDiTest;
import it.civilbeefy.api.TestIntegrazioneBase;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Permessi effettivi dal database: unione dei ruoli, ruolo di sistema, isolamento e cache (ADR 0035, voce 2.3). */
class PermessiEffettiviServiceTest extends TestIntegrazioneBase {

    @Autowired
    PermessiEffettiviService servizio;
    @Autowired
    RuoliAziendaService ruoli;
    @Autowired
    CatalogoPermessi catalogo;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenantA;
    UUID tenantB;

    @BeforeEach
    void setUp() {
        tenantA = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        tenantB = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        ContestoTenant.runAs(tenantA, () -> ruoli.assicuraRuoli(tenantA));
        ContestoTenant.runAs(tenantB, () -> ruoli.assicuraRuoli(tenantB));
    }

    private void assegna(UUID tenant, String utente, String codiceRuolo) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                utente, tenant, codiceRuolo));
    }

    /** Unione dei permessi dei modelli di ruolo con questi codici (come li salva il seed dell'azienda). */
    private static Set<String> unione(String... codici) {
        Set<String> risultato = new java.util.HashSet<>();
        for (String codice : codici) {
            risultato.addAll(ModelliRuolo.trova(codice).orElseThrow().permessi());
        }
        return risultato;
    }

    @Test
    void unUtenteSenzaRuoliNonHaPermessi() {
        assertThat(servizio.permessi(tenantA, "nessuno")).isEmpty();
    }

    @Test
    void sonoLUnioneDeiPermessiDeiRuoli() {
        assegna(tenantA, "u-unione", "caposquadra");
        assegna(tenantA, "u-unione", "capocantiere");
        assertThat(servizio.permessi(tenantA, "u-unione")).isEqualTo(unione("caposquadra", "capocantiere"));
    }

    @Test
    void ilRuoloDiSistemaDaTuttoIlCatalogo() {
        assegna(tenantA, "u-admin", "admin");
        assertThat(servizio.permessi(tenantA, "u-admin"))
                .isEqualTo(catalogo.tutti().stream().map(DefinizionePermesso::codice).collect(
                        java.util.stream.Collectors.toSet()));
    }

    @Test
    void unRuoloDiUnAltraAziendaNonConta() {
        assegna(tenantA, "u-condiviso", "operaio");
        assertThat(servizio.permessi(tenantB, "u-condiviso")).isEmpty();
    }

    @Test
    void iCodiciFuoriCatalogoSiScartano() {
        ContestoTenant.runAs(tenantA, () -> {
            UUID ruolo = UUID.randomUUID();
            jdbc.update("INSERT INTO tenant_roles (id, tenant_id, code, label, kind) VALUES (?, ?, 'prova-codici', "
                    + "'Prova', 'custom')", ruolo, tenantA);
            jdbc.update("INSERT INTO tenant_role_permissions (tenant_id, role_id, permission_code) VALUES "
                    + "(?, ?, 'cantieri-elenco:view'), (?, ?, 'modulo-rimosso:vedere')", tenantA, ruolo, tenantA, ruolo);
        });
        assegna(tenantA, "u-codici", "prova-codici");
        assertThat(servizio.permessi(tenantA, "u-codici")).containsExactly("cantieri-elenco:view");
    }

    @Test
    void laCacheTieneIlValoreFinoAllEspulsione() {
        assertThat(servizio.permessi(tenantA, "u-cache")).isEmpty();
        assegna(tenantA, "u-cache", "operaio");
        // Ancora il valore in cache.
        assertThat(servizio.permessi(tenantA, "u-cache")).isEmpty();
        servizio.espelliUtente(tenantA, "u-cache");
        assertThat(servizio.permessi(tenantA, "u-cache")).isEqualTo(unione("operaio"));
        // L'espulsione dell'azienda svuota tutte le sue voci e non quelle di un'altra.
        assegna(tenantA, "u-cache", "caposquadra");
        servizio.permessi(tenantB, "u-cache");
        servizio.espelliAzienda(tenantA);
        assertThat(servizio.permessi(tenantA, "u-cache")).contains("maestranze-squadra:view");
    }
}
