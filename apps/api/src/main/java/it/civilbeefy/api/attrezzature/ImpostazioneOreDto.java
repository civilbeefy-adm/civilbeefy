package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.condiviso.CalendarioLavorativo;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * Come si segnano le ore dei mezzi sul cantiere (voce 1.16l), con il calendario lavorativo del cantiere in sola
 * lettura: serve al client per dividere un totale settimanale o mensile sui giorni lavorativi anche senza rete, e chi
 * segna le ore non ha per forza il permesso di vedere il Gantt.
 */
public record ImpostazioneOreDto(UUID siteId, String mode, List<Integer> workDays, boolean nationalHolidays,
                                 List<Chiusura> closures, long version) {

    /** Periodo di chiusura del cantiere, estremi inclusi (stessi campi del calendario lavorativo). */
    public record Chiusura(String from, String to) {
    }

    public record Input(@NotNull @Pattern(regexp = "daily|weekly|monthly") String mode) {
    }

    static ImpostazioneOreDto di(UUID siteId, String modo, long versione, CalendarioLavorativo calendario) {
        return new ImpostazioneOreDto(siteId, modo, calendario.giorniSettimana(), calendario.festivitaNazionali(),
                calendario.chiusure().stream().map(c -> new Chiusura(c.dal().toString(), c.al().toString())).toList(),
                versione);
    }
}
