package it.civilbeefy.api.condiviso;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;

/** Costo dei noleggi a giorno lavorativo (voce 1.16f, decisione 26 di Alex). Test puro, senza database. */
class CostoNoleggioTest {

    private static final CalendarioLavorativo LUN_VEN = CalendarioLavorativo.PREDEFINITO;

    private static BigDecimal costo(String tariffa, String unita, String dal, String al, CalendarioLavorativo cal) {
        return CostoNoleggio.costo(new BigDecimal(tariffa), unita, LocalDate.parse(dal), LocalDate.parse(al), cal)
                .setScale(2, RoundingMode.HALF_UP);
    }

    @Test
    void festivitaEPasquetta() {
        assertThat(CalendarioLavorativo.pasqua(2026)).isEqualTo(LocalDate.of(2026, 4, 5));
        assertThat(LUN_VEN.lavorativo(LocalDate.of(2026, 4, 6))).isFalse();      // lunedì di Pasqua
        assertThat(LUN_VEN.lavorativo(LocalDate.of(2026, 12, 8))).isFalse();     // Immacolata
        assertThat(LUN_VEN.lavorativo(LocalDate.of(2026, 12, 12))).isFalse();    // sabato
        assertThat(LUN_VEN.lavorativo(LocalDate.of(2026, 12, 14))).isTrue();
        assertThat(LUN_VEN.lavorativi(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31))).isEqualTo(21);
    }

    @Test
    void unMeseInteroCostaLaTariffaPiena() {
        // Il «Fatto quando» della voce: gru a 3.000 €/mese per tutto dicembre 2026 (21 giorni lavorativi).
        assertThat(costo("3000", "month", "2026-12-01", "2026-12-31", LUN_VEN)).isEqualByComparingTo("3000.00");
        // Anche se il noleggio parte il sabato prima e finisce la domenica dopo il mese.
        assertThat(costo("3000", "month", "2026-11-28", "2027-01-03", LUN_VEN))
                .isEqualByComparingTo(costo("3000", "month", "2026-11-28", "2026-11-30", LUN_VEN)
                        .add(new BigDecimal("3000.00")).add(costo("3000", "month", "2027-01-01", "2027-01-03", LUN_VEN)));
    }

    @Test
    void unaParteDelMeseSiContaAGiorniLavorativi() {
        // 1-15 dicembre 2026: 10 giorni lavorativi su 21.
        assertThat(costo("3000", "month", "2026-12-01", "2026-12-15", LUN_VEN)).isEqualByComparingTo("1428.57");
    }

    @Test
    void settimanaEGiorno() {
        assertThat(costo("1000", "week", "2026-12-14", "2026-12-20", LUN_VEN)).isEqualByComparingTo("1000.00");
        assertThat(costo("1000", "week", "2026-12-14", "2026-12-16", LUN_VEN)).isEqualByComparingTo("600.00");
        // Settimana con l'Immacolata (martedì 8): 4 giorni lavorativi, la settimana intera costa sempre 1.000 €.
        assertThat(costo("1000", "week", "2026-12-07", "2026-12-13", LUN_VEN)).isEqualByComparingTo("1000.00");
        assertThat(costo("100", "day", "2026-12-14", "2026-12-20", LUN_VEN)).isEqualByComparingTo("500.00");
        assertThat(costo("100", null, "2026-12-19", "2026-12-20", LUN_VEN)).isEqualByComparingTo("0.00");
    }

    @Test
    void calendarioDelCantiereEMeseTuttoChiuso() {
        // Cantiere che lavora anche il sabato: dicembre 2026 ha 24 giorni lavorativi (8, 25 e 26 festivi), il mese intero resta 3.000 €.
        var conSabato = new CalendarioLavorativo(Set.of(1, 2, 3, 4, 5, 6), true, List.of());
        assertThat(costo("3000", "month", "2026-12-01", "2026-12-31", conSabato)).isEqualByComparingTo("3000.00");
        assertThat(costo("2400", "month", "2026-12-01", "2026-12-05", conSabato)).isEqualByComparingTo("500.00");
        // Agosto tutto chiuso: il noleggio si paga lo stesso, a giorni di calendario.
        var agostoChiuso = new CalendarioLavorativo(Set.of(1, 2, 3, 4, 5), true,
                List.of(new CalendarioLavorativo.Chiusura(LocalDate.of(2026, 8, 1), LocalDate.of(2026, 8, 31))));
        assertThat(costo("3100", "month", "2026-08-01", "2026-08-31", agostoChiuso)).isEqualByComparingTo("3100.00");
        assertThat(costo("3100", "month", "2026-08-01", "2026-08-10", agostoChiuso)).isEqualByComparingTo("1000.00");
    }
}
