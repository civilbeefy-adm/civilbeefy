package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Costo delle ore di un cantiere in un periodo, di norma la settimana (voce 1.12h). Contiene il costo orario: lo
 * legge solo chi vede l'elenco personale ({@code maestranze-elenco:view}). Il costo di un giorno è ore effettive ×
 * costo orario di oggi della persona; la cassa integrazione non ha ancora un costo (decisione del 12/12/2026, 1.12e).
 *
 * <p>Stato del foglio di un giorno, per il contatore «uguali · diverse · senza foglio»: {@code same} la persona ha
 * inviato le ore e valgono quelle, {@code different} il capocantiere le ha cambiate, {@code no_sheet} la persona non
 * ha inviato nulla (le ore le ha scritte solo il capocantiere).
 */
public record CostoOreDto(LocalDate from, LocalDate to, UUID siteId, List<PersonaCosto> people, Totali totals) {

    static final String UGUALI = "same";
    static final String DIVERSE = "different";
    static final String SENZA_FOGLIO = "no_sheet";

    /** Una persona con le ore del periodo; {@code cost} è vuoto se manca il costo orario (0 nell'elenco). */
    public record PersonaCosto(UUID workerId, String kind, String firstName, String lastName, String qualification,
                          String companyName, BigDecimal hourlyCost, List<Giorno> days, BigDecimal hours,
                          BigDecimal cigHours, BigDecimal cost) {
    }

    /** Un giorno con ore: ore effettive, cassa integrazione effettiva, stato del foglio, conferma e costo. */
    public record Giorno(LocalDate date, BigDecimal hours, BigDecimal cigHours, String sheet, boolean confirmed,
                         BigDecimal cost) {
    }

    /**
     * Totali del periodo. {@code withoutCost}: persone con ore ma senza costo orario (il totale del costo le esclude).
     */
    public record Totali(BigDecimal hours, BigDecimal cigHours, BigDecimal cost, int same, int different,
                         int noSheet, int withoutCost) {
    }

    static Giorno giorno(OraLavoro r, BigDecimal costoOrario) {
        String foglio = r.getWorkerSentAt() == null || r.getWorkerHours() == null ? SENZA_FOGLIO
                : r.getManagerHours() != null && r.getManagerHours().compareTo(r.getWorkerHours()) != 0 ? DIVERSE
                : UGUALI;
        BigDecimal ore = r.oreEffettive();
        return new Giorno(r.getWorkDate(), ore, r.cigEffettiva(), foglio, r.isConfirmed(), costo(ore, costoOrario));
    }

    /** Vuoto se manca il costo orario: nell'elenco non inserito vale 0 (la colonna non ammette il vuoto). */
    static BigDecimal costo(BigDecimal ore, BigDecimal costoOrario) {
        return ore == null || costoOrario == null || costoOrario.signum() == 0 ? null : ore.multiply(costoOrario).setScale(2, RoundingMode.HALF_UP);
    }
}
