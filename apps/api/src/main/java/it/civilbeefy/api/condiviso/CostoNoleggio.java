package it.civilbeefy.api.condiviso;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;

/**
 * Costo maturato di un noleggio (voce 1.16f, decisione 26 di Alex del 16/12/2026): quello che l'azienda paga,
 * indipendente dalle ore lavorate. La tariffa si riporta al giorno lavorativo del calendario del cantiere e si conta
 * per ogni giorno lavorativo del noleggio:
 * <ul>
 *   <li>al mese: tariffa ÷ giorni lavorativi del mese;</li>
 *   <li>a settimana (lunedì-domenica): tariffa ÷ giorni lavorativi della settimana;</li>
 *   <li>al giorno: la tariffa stessa.</li>
 * </ul>
 * Così un mese (o una settimana) intero costa sempre la tariffa piena. Un mese o una settimana senza alcun giorno
 * lavorativo (cantiere chiuso tutto il periodo) si conta a giorni di calendario, perché il noleggio si paga lo stesso.
 * Stessa regola di {@code costoNoleggio} in {@code attrezzature.model.ts} del frontend.
 */
public final class CostoNoleggio {

    private CostoNoleggio() {
    }

    /** Costo del noleggio dal giorno {@code dal} al giorno {@code al}, estremi inclusi, con 6 decimali. */
    public static BigDecimal costo(BigDecimal tariffa, String unita, LocalDate dal, LocalDate al,
                                   CalendarioLavorativo calendario) {
        if (tariffa == null || dal == null || al == null || al.isBefore(dal)) {
            return BigDecimal.ZERO;
        }
        if (!"month".equals(unita) && !"week".equals(unita)) {
            return tariffa.multiply(BigDecimal.valueOf(calendario.lavorativi(dal, al)));
        }
        boolean mese = "month".equals(unita);
        BigDecimal totale = BigDecimal.ZERO;
        LocalDate inizio = mese ? dal.withDayOfMonth(1) : dal.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        while (!inizio.isAfter(al)) {
            LocalDate fine = mese ? inizio.with(TemporalAdjusters.lastDayOfMonth()) : inizio.plusDays(6);
            LocalDate da = inizio.isBefore(dal) ? dal : inizio;
            LocalDate a = fine.isAfter(al) ? al : fine;
            long periodo = calendario.lavorativi(inizio, fine);
            long usati = calendario.lavorativi(da, a);
            if (periodo == 0) {
                periodo = ChronoUnit.DAYS.between(inizio, fine) + 1;
                usati = ChronoUnit.DAYS.between(da, a) + 1;
            }
            totale = totale.add(tariffa.multiply(BigDecimal.valueOf(usati))
                    .divide(BigDecimal.valueOf(periodo), 6, RoundingMode.HALF_UP));
            inizio = fine.plusDays(1);
        }
        return totale;
    }
}
