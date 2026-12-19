package it.civilbeefy.api.cruscotto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Risposte dei blocchi della Dashboard (voce 1.8d). Sola lettura, calcolate al momento dai dati dei moduli: nessuna
 * tabella propria. Un campo {@code null} vuol dire «non per te» (manca il permesso) oppure «non ancora disponibile»:
 * mai un numero inventato.
 */
public final class CruscottoDto {

    private CruscottoDto() {
    }

    /**
     * «Operativa di oggi»: conteggi delle cose da fare. Ogni campo c'è solo con il permesso della pagina che lo
     * risolve, altrimenti è {@code null} (il blocco non mostra la riga).
     */
    public record Oggi(LocalDate date, Integer hoursToConfirm, Integer deliveryNotesToReview, Integer openReports,
                       Integer tasksOpen, Integer myTasksOpen, Boolean myHoursToSend, Integer reportsNotClosed) {
    }

    /** «Rapportino di oggi»: un cantiere in corso con presenti, ore e stato del rapportino. */
    public record RapportinoOggi(UUID siteId, String siteCode, String siteName, int people, BigDecimal hours,
                                 String status) {
    }

    /** Ore e persone di una settimana (da lunedì). */
    public record Settimana(LocalDate weekStart, BigDecimal hours, int people) {
    }

    /** «Ore e presenze»: oggi e le ultime 8 settimane, sui cantieri dell'ambito. */
    public record Presenze(LocalDate date, int peopleToday, BigDecimal hoursToday, List<Settimana> weeks) {
    }

    /** Una scadenza di un'attrezzatura: {@code days} negativo se è già scaduta. */
    public record Scadenza(UUID equipmentId, String equipmentName, String kind, LocalDate date, long days,
                           String siteName) {
    }

    /** Una segnalazione aperta (ultime cinque). */
    public record SegnalazioneAperta(UUID id, String equipmentName, String kind, String status, String description,
                                     String siteName, Instant createdAt) {
    }

    /** «Segnalazioni aperte»: quante sono, quanti guasti, le ultime. */
    public record Segnalazioni(int open, int faults, List<SegnalazioneAperta> latest) {
    }

    /**
     * Semaforo di un cantiere. Livelli {@code ok | attenzione | critico}, complessivo anche {@code chiuso}.
     * {@code costDeviation}, {@code bidCost}, {@code costs} e {@code costSource} solo a chi vede i costi operativi;
     * {@code costSource}: {@code industrial} (costi industriali della Contabilità) o {@code manual} (costo a mano
     * della scheda, finché il cantiere non ha costi registrati).
     */
    public record StatoCantiere(UUID id, String code, String name, String status, int progress, LocalDate endDate,
                                long delayDays, String costLevel, String timeLevel, String level,
                                BigDecimal costDeviation, BigDecimal bidCost, BigDecimal costs, String costSource) {
    }

    /**
     * Elenco del semaforo con la fonte dei costi: {@code industrial} per tutti i cantieri, {@code manual} per nessuno
     * (costo a mano della scheda cantiere), {@code mixed} se alcuni cantieri hanno costi registrati e altri no.
     */
    public record StatoCantieri(String costSource, List<StatoCantiere> sites) {
    }

    /**
     * Numeri di un cantiere. {@code collected} (incassato) e {@code overdue} (fatture scadute non incassate) solo se il
     * fatturato viene dalle fatture della Contabilità attiva ({@code invoicedSource = accounting}), altrimenti null.
     */
    public record NumeriCantiere(UUID id, String code, String name, BigDecimal amount, BigDecimal invoiced,
                                 BigDecimal portfolio, int progress, BigDecimal collected, BigDecimal overdue,
                                 String invoicedSource) {
    }

    /**
     * «Numeri»: importo dei lavori, fatturato ad oggi, portafoglio (importo meno fatturato), avanzamento pesato
     * sugli importi, personale impegnato oggi e per settimana. {@code invoicedSource}: {@code accounting} (fatture
     * della Contabilità attiva, voce 1.8e), {@code manual} (fatturato a mano delle schede) o {@code mixed}.
     * {@code collected}, {@code toCollect} e {@code overdue}: incassato, da incassare e scaduto sulle sole fatture
     * registrate; null se nessun cantiere ne ha.
     */
    public record Numeri(BigDecimal amount, BigDecimal invoiced, BigDecimal portfolio, int progress,
                         int peopleToday, List<Settimana> weeks, String invoicedSource,
                         List<NumeriCantiere> sites, BigDecimal collected, BigDecimal toCollect, BigDecimal overdue) {
    }

    /**
     * Una categoria dei costi operativi. {@code available = false}: il modulo da cui arriva non c'è ancora,
     * {@code total} è {@code null} e {@code pending} dice con cosa arriverà.
     */
    public record Categoria(String key, String label, boolean available, BigDecimal total, String pending) {
    }

    /** Costi di un mese ({@code AAAA-MM}) per categoria (solo quelle disponibili). */
    public record Mese(String month, BigDecimal personale, BigDecimal subappalti, BigDecimal materiali,
                       BigDecimal noleggi, BigDecimal total) {
    }

    /** Costi di un cantiere nel periodo. */
    public record CostiCantiere(UUID id, String code, String name, BigDecimal personale, BigDecimal subappalti,
                                BigDecimal materiali, BigDecimal noleggi, BigDecimal total) {
    }

    /** «Costi operativi» nel periodo, andamento degli ultimi 12 mesi fino a {@code to}, per cantiere. */
    public record CostiOperativi(LocalDate from, LocalDate to, BigDecimal total, List<Categoria> categories,
                                 List<Mese> months, List<CostiCantiere> sites) {
    }
}
