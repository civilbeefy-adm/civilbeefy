package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Costi industriali di un cantiere in un periodo (voce 1.17a), calcolati sul server. Una categoria per tipo di costo
 * (sempre tutte e cinque, anche a zero), con le righe di dettaglio; sotto il totale spese generali e utile dalle
 * percentuali del cantiere. {@code warnings}: dati mancanti che rendono il totale incompleto; {@code notes}: righe
 * escluse di proposito (ore di ditte pagate a SAL, DDT compresi in un SAL di fornitura e posa).
 */
public record CostiIndustrialiDto(UUID siteId, LocalDate from, LocalDate to, List<Categoria> categories,
                                  BigDecimal total, BigDecimal overheadPct, BigDecimal overhead,
                                  BigDecimal profitPct, BigDecimal profit, BigDecimal grandTotal,
                                  List<String> warnings, List<String> notes, Instant computedAt) {

    public record Categoria(String category, BigDecimal total, List<Riga> rows) {
    }

    /**
     * Riga di dettaglio. {@code source}: {@code hours} (ore × costo orario), {@code sal} (SAL confermato),
     * {@code ddt} (materiale caricato dai DDT), {@code rental} (noleggio maturato), {@code purchase} (acquisto), {@code fuel} (carico di gasolio),
     * {@code manual} (costo scritto a mano: {@code refId} è l'id del costo, modificabile).
     */
    public record Riga(String source, UUID refId, String label, LocalDate date, BigDecimal quantity, String unit,
                       BigDecimal unitCost, BigDecimal amount) {
    }
}
