package it.civilbeefy.api.condiviso;

import java.time.LocalDate;
import java.time.MonthDay;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Giorni lavorativi di un cantiere (voce 1.10c): giorni della settimana lavorati (ISO, 1 = lunedì … 7 = domenica),
 * festività nazionali italiane con il lunedì di Pasqua, chiusure (ferie, maltempo) con gli estremi inclusi. Stessa
 * regola di {@code eLavorativo} in {@code gantt.calendario.ts} del frontend.
 */
public final class CalendarioLavorativo {

    /** Lunedì-venerdì con le festività nazionali, nessuna chiusura: il calendario di un cantiere mai modificato. */
    public static final CalendarioLavorativo PREDEFINITO =
            new CalendarioLavorativo(Set.of(1, 2, 3, 4, 5), true, List.of());

    private static final List<MonthDay> FESTIVI_FISSI = List.of(MonthDay.of(1, 1), MonthDay.of(1, 6),
            MonthDay.of(4, 25), MonthDay.of(5, 1), MonthDay.of(6, 2), MonthDay.of(8, 15), MonthDay.of(11, 1),
            MonthDay.of(12, 8), MonthDay.of(12, 25), MonthDay.of(12, 26));

    /** Periodo di chiusura, estremi inclusi. */
    public record Chiusura(LocalDate dal, LocalDate al) {
    }

    private final Set<Integer> giorniSettimana;
    private final boolean festivitaNazionali;
    private final List<Chiusura> chiusure;
    private final Map<Integer, LocalDate> pasquette = new HashMap<>();

    public CalendarioLavorativo(Set<Integer> giorniSettimana, boolean festivitaNazionali, List<Chiusura> chiusure) {
        this.giorniSettimana = Set.copyOf(giorniSettimana);
        this.festivitaNazionali = festivitaNazionali;
        this.chiusure = List.copyOf(chiusure);
    }

    /** Giorni della settimana lavorati (ISO: 1 = lunedì … 7 = domenica), in ordine. */
    public List<Integer> giorniSettimana() {
        return giorniSettimana.stream().sorted().toList();
    }

    public boolean festivitaNazionali() {
        return festivitaNazionali;
    }

    public List<Chiusura> chiusure() {
        return chiusure;
    }

    public boolean lavorativo(LocalDate giorno) {
        if (!giorniSettimana.contains(giorno.getDayOfWeek().getValue())) {
            return false;
        }
        if (festivitaNazionali && (FESTIVI_FISSI.contains(MonthDay.from(giorno))
                || giorno.equals(pasquette.computeIfAbsent(giorno.getYear(), a -> pasqua(a).plusDays(1))))) {
            return false;
        }
        return chiusure.stream().noneMatch(c -> !giorno.isBefore(c.dal()) && !giorno.isAfter(c.al()));
    }

    /** Giorni lavorativi tra due date, estremi inclusi (0 se la fine precede l'inizio). */
    public int lavorativi(LocalDate dal, LocalDate al) {
        int n = 0;
        for (LocalDate g = dal; !g.isAfter(al); g = g.plusDays(1)) {
            if (lavorativo(g)) {
                n++;
            }
        }
        return n;
    }

    /** Domenica di Pasqua (algoritmo anonimo gregoriano), come nel frontend. */
    static LocalDate pasqua(int anno) {
        int a = anno % 19;
        int b = anno / 100;
        int c = anno % 100;
        int d = b / 4;
        int e = b % 4;
        int f = (b + 8) / 25;
        int g = (b - f + 1) / 3;
        int h = (19 * a + b - d - g + 15) % 30;
        int i = c / 4;
        int k = c % 4;
        int l = (32 + 2 * e + 2 * i - h - k) % 7;
        int m = (a + 11 * h + 22 * l) / 451;
        int mese = (h + l - 7 * m + 114) / 31;
        int giorno = (h + l - 7 * m + 114) % 31 + 1;
        return LocalDate.of(anno, mese, giorno);
    }
}
