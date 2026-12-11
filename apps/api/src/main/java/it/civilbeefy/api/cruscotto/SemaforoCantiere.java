package it.civilbeefy.api.cruscotto;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

/**
 * Semaforo di un cantiere, uguale a quello della scheda cantiere ({@code features/cantieri/semaforo.ts}, voce 1.9):
 * costi confrontati con la quota del costo di gara pari all'avanzamento, tempi come giorni oltre la fine prevista; il
 * complessivo è il peggiore dei due. Calcolato sul server così chi non vede i costi riceve solo il livello.
 */
final class SemaforoCantiere {

    private static final List<String> ORDINE = List.of("ok", "attenzione", "critico");

    record Esito(String costi, String tempi, String complessivo, BigDecimal scostamentoCosti, long giorniRitardo) {
    }

    private SemaforoCantiere() {
    }

    static Esito calcola(String stato, BigDecimal costoGara, BigDecimal costi, int avanzamento, LocalDate fine,
                         Map<String, Object> soglie, LocalDate oggi) {
        double costiAttenzione = soglia(soglie, "costiAttenzione", 5);
        double costiCritico = soglia(soglie, "costiCritico", 10);
        double ritardoAttenzione = soglia(soglie, "ritardoAttenzione", 7);
        double ritardoCritico = soglia(soglie, "ritardoCritico", 15);

        BigDecimal atteso = (costoGara == null ? BigDecimal.ZERO : costoGara)
                .multiply(BigDecimal.valueOf(avanzamento)).divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP);
        BigDecimal scostamento = atteso.signum() > 0
                ? (costi == null ? BigDecimal.ZERO : costi).subtract(atteso).multiply(BigDecimal.valueOf(100))
                        .divide(atteso, 1, RoundingMode.HALF_UP)
                : null;
        String livelloCosti = scostamento == null ? "ok" : livello(scostamento.doubleValue(), costiAttenzione, costiCritico);
        long ritardo = fine != null && avanzamento < 100 && !"closed".equals(stato)
                ? Math.max(0, ChronoUnit.DAYS.between(fine, oggi)) : 0;
        String livelloTempi = livello(ritardo, ritardoAttenzione, ritardoCritico);
        String peggiore = ORDINE.get(Math.max(ORDINE.indexOf(livelloCosti), ORDINE.indexOf(livelloTempi)));
        return new Esito(livelloCosti, livelloTempi, "closed".equals(stato) ? "chiuso" : peggiore, scostamento, ritardo);
    }

    private static String livello(double valore, double attenzione, double critico) {
        return valore > critico ? "critico" : valore > attenzione ? "attenzione" : "ok";
    }

    private static double soglia(Map<String, Object> soglie, String chiave, double predefinita) {
        Object v = soglie.get(chiave);
        if (v == null || "".equals(v)) {
            return predefinita;
        }
        try {
            double d = Double.parseDouble(v.toString());
            return Double.isFinite(d) && d >= 0 ? d : predefinita;
        } catch (NumberFormatException e) {
            return predefinita;
        }
    }
}
