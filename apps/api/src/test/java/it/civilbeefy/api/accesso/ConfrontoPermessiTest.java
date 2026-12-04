package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import it.civilbeefy.api.tenant.TenantProperties;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

/** Confronto token/database in modalità ibrido (ADR 0035, voce 2.3): conta, non concede e non fallisce mai. */
class ConfrontoPermessiTest {

    private static final UUID AZIENDA = UUID.randomUUID();

    private final PermessiEffettiviService servizio = mock(PermessiEffettiviService.class);
    private final SimpleMeterRegistry metriche = new SimpleMeterRegistry();

    private ConfrontoPermessi confronto(SorgentePermessi sorgente) {
        return new ConfrontoPermessi(servizio, new TenantProperties("tenant_id"),
                new SicurezzaProperties("roles", sorgente), metriche);
    }

    private static Jwt token(String tenant) {
        var b = Jwt.withTokenValue("t").header("alg", "none").subject("utente-1").issuedAt(Instant.now());
        if (tenant != null) {
            b.claim("tenant_id", tenant);
        }
        return b.claim("roles", java.util.List.of("operator")).build();
    }

    private double differenze(String lato) {
        var c = metriche.find("civilbeefy.permessi.differenze").tag("lato", lato).counter();
        return c == null ? 0 : c.count();
    }

    @Test
    void conLaSorgenteClaimNonLeggeIlDatabase() {
        confronto(SorgentePermessi.CLAIM).confronta(token(AZIENDA.toString()), Set.of("maestranze-ore:view"));
        verify(servizio, never()).permessi(any(), any());
        assertThat(metriche.getMeters()).isEmpty();
    }

    @Test
    void permessiUgualiNonProduconoDifferenze() {
        when(servizio.permessi(AZIENDA, "utente-1")).thenReturn(Set.of("maestranze-ore:view", "cantieri-elenco:view"));
        confronto(SorgentePermessi.IBRIDO).confronta(token(AZIENDA.toString()), Set.of("maestranze-ore:view", "cantieri-elenco:view"));
        assertThat(differenze("solo_token")).isZero();
        assertThat(differenze("solo_database")).isZero();
        assertThat(metriche.counter("civilbeefy.permessi.confronti").count()).isEqualTo(1);
    }

    @Test
    void contaLeDifferenzeNeiDueSensi() {
        when(servizio.permessi(AZIENDA, "utente-1")).thenReturn(Set.of("maestranze-ore:view", "maestranze-squadra:view"));
        confronto(SorgentePermessi.IBRIDO).confronta(token(AZIENDA.toString()), Set.of("maestranze-ore:view", "cantieri-elenco:view",
                "attachments:read"));
        assertThat(differenze("solo_token")).isEqualTo(2);
        assertThat(differenze("solo_database")).isEqualTo(1);
    }

    @Test
    void unErroreDiLetturaSiContaENonPropaga() {
        when(servizio.permessi(any(), any())).thenThrow(new IllegalStateException("database non raggiungibile"));
        confronto(SorgentePermessi.IBRIDO).confronta(token(AZIENDA.toString()), Set.of("maestranze-ore:view"));
        assertThat(metriche.counter("civilbeefy.permessi.letture_fallite").count()).isEqualTo(1);
    }

    @Test
    void senzaAziendaValidaNonFaNulla() {
        confronto(SorgentePermessi.IBRIDO).confronta(token(null), Set.of("maestranze-ore:view"));
        confronto(SorgentePermessi.IBRIDO).confronta(token("non-un-uuid"), Set.of("maestranze-ore:view"));
        verify(servizio, never()).permessi(any(), any());
    }
}
