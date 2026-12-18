package it.civilbeefy.api.fornitori;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Regole pure dell'Indagine di mercato (voce 1.18a): nome normalizzato e partita IVA. */
class NomiAziendeTest {

    @Test
    void laStessaAziendaScrittaInModiDiversiHaLaStessaChiave() {
        assertThat(NomiAziende.chiave("Rossi S.r.l.")).isEqualTo("rossi");
        assertThat(NomiAziende.chiave("ROSSI SRL")).isEqualTo("rossi");
        assertThat(NomiAziende.chiave("  rossi  ")).isEqualTo("rossi");
        assertThat(NomiAziende.chiave("Edilizia Verdi & C. s.n.c.")).isEqualTo("edilizia verdi");
        assertThat(NomiAziende.chiave("Città Calcestruzzi S.p.A.")).isEqualTo("citta calcestruzzi");
        assertThat(NomiAziende.chiave("F.lli Bianchi")).isEqualTo("bianchi");
        assertThat(NomiAziende.chiave("Nolo-Gru Sud")).isEqualTo("nolo gru sud");
    }

    @Test
    void leParoleVereDelNomeRestano() {
        assertThat(NomiAziende.chiave("Di Marco Costruzioni srl"))
                .isNotEqualTo(NomiAziende.chiave("Marco Costruzioni srl"));
        assertThat(NomiAziende.chiave("Impresa Rossi")).isEqualTo("impresa rossi");
        assertThat(NomiAziende.chiave("Coop Edile Sud")).isEqualTo("coop edile sud");
    }

    @Test
    void unNomeFattoSoloDiFormeSocietarieNonRestaVuoto() {
        assertThat(NomiAziende.chiave("S.r.l.")).isEqualTo("srl");
        assertThat(NomiAziende.chiave(null)).isEmpty();
    }

    @Test
    void partitaIva() {
        assertThat(NomiAziende.pulisciPartitaIva(" IT 0774 3110 017 ")).isEqualTo("07743110017");
        assertThat(NomiAziende.pulisciPartitaIva("  ")).isNull();
        assertThat(NomiAziende.partitaIvaValida("07643520567")).isTrue();
        assertThat(NomiAziende.partitaIvaValida("07643520568")).isFalse();
        assertThat(NomiAziende.partitaIvaValida("1234")).isFalse();
    }
}
