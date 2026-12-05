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

/** Contratto dell'ambito dei dati (ADR 0035, sezione 7): ripiego di nucleo e scelta dell'implementazione. */
class AmbitoDatiTest extends TestIntegrazioneBase {

    @Autowired
    AmbitiDati ambiti;
    @Autowired
    RuoliAziendaService ruoli;
    @Autowired
    TransactionTemplate tx;
    @Autowired
    TenantRepository tenants;
    @Autowired
    LicenzaRepository licenses;
    @Autowired
    JdbcTemplate jdbc;

    UUID tenant;

    @BeforeEach
    void setUp() {
        tenant = DatiDiTest.createTenant(tx, tenants, licenses, "base", Set.of(), 0);
        ContestoTenant.runAs(tenant, () -> ruoli.assicuraRuoli(tenant));
    }

    private void assegna(String utente, String codice) {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "INSERT INTO user_roles (tenant_id, user_id, role_id) "
                        + "SELECT tenant_id, ?, id FROM tenant_roles WHERE tenant_id = ? AND code = ?",
                utente, tenant, codice));
    }

    @Test
    void ruoliConAmbitoTuttiVedonoTutto() {
        assegna("u-tutti", "proprieta");
        assegna("u-sistema", "admin");
        assertThat(ambiti.risorseVisibili(tenant, "u-tutti", "cantiere")).isInstanceOf(AmbitoRisorse.Tutte.class);
        assertThat(ambiti.risorseVisibili(tenant, "u-sistema", "cantiere")).isInstanceOf(AmbitoRisorse.Tutte.class);
    }

    @Test
    void unRuoloAssegnatoSenzaImplementazioneDiDominioNonVedeNulla() {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'operaio'", tenant));
        assegna("u-assegnato", "operaio");
        assertThat(ambiti.risorseVisibili(tenant, "u-assegnato", "cantiere"))
                .isEqualTo(AmbitoRisorse.nessuna());
    }

    @Test
    void bastaUnRuoloConAmbitoTuttiPerVedereTutto() {
        ContestoTenant.runAs(tenant, () -> jdbc.update(
                "UPDATE tenant_roles SET data_scope = 'assigned' WHERE tenant_id = ? AND code = 'operaio'", tenant));
        assegna("u-misto", "operaio");
        assegna("u-misto", "proprieta");
        assertThat(ambiti.risorseVisibili(tenant, "u-misto", "cantiere")).isInstanceOf(AmbitoRisorse.Tutte.class);
    }

    @Test
    void unUtenteSenzaRuoliNonVedeNulla() {
        assertThat(ambiti.risorseVisibili(tenant, "u-nessuno", "cantiere")).isEqualTo(AmbitoRisorse.nessuna());
    }

    @Test
    void unaImplementazioneDiDominioHaLaPrecedenzaSulNucleo() {
        UUID visibile = UUID.randomUUID();
        AmbitoDati dominio = new AmbitoDati() {
            @Override
            public boolean gestisce(String tipo) {
                return "cantiere".equals(tipo);
            }

            @Override
            public AmbitoRisorse risorseVisibili(UUID t, String utente, String tipo) {
                return new AmbitoRisorse.Insieme(Set.of(visibile));
            }
        };
        var nucleo = new AmbitoDatiNucleo(jdbc);
        var ambitiConDominio = new AmbitiDati(java.util.List.of(dominio, nucleo), nucleo);
        var cantieri = ambitiConDominio.risorseVisibili(tenant, "u", "cantiere");
        assertThat(cantieri.consente(visibile)).isTrue();
        assertThat(cantieri.consente(UUID.randomUUID())).isFalse();
        // Un altro tipo non governato dal dominio ricade nel nucleo (utente senza ruoli: nessuna).
        assertThat(ambitiConDominio.risorseVisibili(tenant, "u", "altro")).isEqualTo(AmbitoRisorse.nessuna());
    }
}
