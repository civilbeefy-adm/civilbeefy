package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Numeri automatici della situazione del cantiere «a tutto il…» (voce 1.17d, ADR 0050), calcolati dal server fino alla
 * data. Finché la situazione è in bozza si ricalcolano a ogni richiesta; alla conferma diventano la sua fotografia
 * ({@code snapshot}) e non cambiano più. I totali (TOT A, TOT P, spese generali, utile) li compone il client con le
 * righe scritte a mano, che sotto lucchetto non cambiano neanche loro.
 *
 * @param site         dati della scheda cantiere al momento del calcolo
 * @param a1           A1, lavori contabilizzati: SAL della contabilità attiva fino alla data più le liste in economia
 *                     collegate (le fatture non contano: fatturano lavori già nei SAL)
 * @param a4           A4 automatica: accordi bonari fino alla data
 * @param openReservesRequested riserve non ancora chiuse da un accordo, importo richiesto (solo informazione)
 * @param p1           P1, costi industriali dall'inizio del cantiere fino alla data (voce 1.17a)
 * @param p1UpToYear   P1 fino al 31/12 di ciascun anno di confine delle spese generali per periodo
 */
public record FigureSituazioneDto(UUID siteId, LocalDate asOf, Cantiere site, BigDecimal a1, List<SalA1> a1Rows,
                                  BigDecimal a4, List<Accordo> a4Rows, BigDecimal openReservesRequested,
                                  BigDecimal p1, Map<String, BigDecimal> p1ByCategory,
                                  Map<String, BigDecimal> p1UpToYear, List<String> p1Warnings,
                                  Instant computedAt) {

    public record Cantiere(String code, String name, String client, BigDecimal amount, BigDecimal overheadPct) {
    }

    /** Un SAL attivo con le sue liste in economia: {@code total} = importo del SAL + liste. */
    public record SalA1(UUID id, String number, LocalDate date, BigDecimal amount, BigDecimal economyLists,
                        BigDecimal total) {
    }

    public record Accordo(UUID id, String number, LocalDate date, BigDecimal amount) {
    }
}
