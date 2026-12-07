package it.civilbeefy.api.cantieri;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Regole del cronoprogramma senza database (voce 1.10b). */
class PianoAttivitaTest {

    static final UUID TENANT = UUID.randomUUID();
    static final UUID SITO = UUID.randomUUID();

    static AttivitaCantiere attivita(UUID id, UUID padre, String inizio, String fine, int avanzamento,
                                     boolean milestone, List<Collegamento> links) {
        var a = new AttivitaCantiere(id, TENANT, SITO, "u", Instant.EPOCH);
        a.aggiorna(new AttivitaCantiereDto.Input(SITO, padre, "A", LocalDate.parse(inizio), LocalDate.parse(fine),
                avanzamento, milestone, 0, null, null, links, null), "u", Instant.EPOCH);
        return a;
    }

    static Map<UUID, AttivitaCantiere> piano(AttivitaCantiere... a) {
        Map<UUID, AttivitaCantiere> m = new LinkedHashMap<>();
        for (AttivitaCantiere x : a) {
            m.put(x.getId(), x);
        }
        return m;
    }

    static Collegamento fs(UUID id) {
        return new Collegamento(id, "FS", 0);
    }

    @Test
    void groupTakesEarliestStartLatestEndAndWeightedProgress() {
        var a = attivita(UUID.randomUUID(), null, "2026-01-01", "2026-01-10", 100, false, List.of()); // 10 giorni
        var b = attivita(UUID.randomUUID(), null, "2026-01-11", "2026-01-30", 0, false, List.of()); // 20 giorni
        var d = PianoAttivita.derivati(List.of(b, a));
        assertThat(d.inizio()).isEqualTo(LocalDate.parse("2026-01-01"));
        assertThat(d.fine()).isEqualTo(LocalDate.parse("2026-01-30"));
        assertThat(d.avanzamento()).isEqualTo(33); // (10*100 + 20*0) / 30
    }

    @Test
    void parentMustExistNotBeMilestoneNorItselfNorADescendant() {
        UUID radice = UUID.randomUUID();
        UUID figlio = UUID.randomUUID();
        UUID milestone = UUID.randomUUID();
        var tutte = piano(
                attivita(radice, null, "2026-01-01", "2026-01-10", 0, false, List.of()),
                attivita(figlio, radice, "2026-01-01", "2026-01-05", 0, false, List.of()),
                attivita(milestone, null, "2026-01-03", "2026-01-03", 0, true, List.of()));

        assertThatCode(() -> PianoAttivita.verificaPadre(tutte, UUID.randomUUID(), radice)).doesNotThrowAnyException();
        assertThatThrownBy(() -> PianoAttivita.verificaPadre(tutte, UUID.randomUUID(), UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> PianoAttivita.verificaPadre(tutte, UUID.randomUUID(), milestone))
                .isInstanceOf(ResponseStatusException.class);
        // La radice dentro al proprio figlio chiuderebbe un anello.
        assertThatThrownBy(() -> PianoAttivita.verificaPadre(tutte, radice, figlio))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> PianoAttivita.verificaPadre(tutte, radice, radice))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void nestingIsLimited() {
        UUID padre = null;
        var tutte = new LinkedHashMap<UUID, AttivitaCantiere>();
        for (int i = 0; i < PianoAttivita.PROFONDITA_MASSIMA + 1; i++) {
            UUID id = UUID.randomUUID();
            tutte.put(id, attivita(id, padre, "2026-01-01", "2026-01-02", 0, false, List.of()));
            padre = id;
        }
        UUID ultimo = padre;
        // Sotto l'ultimo livello ammesso ce ne sarebbe uno di troppo.
        assertThatThrownBy(() -> PianoAttivita.verificaPadre(tutte, UUID.randomUUID(), ultimo))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void linksRejectSelfDuplicatesAndCyclesThroughSeveralTasks() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        // b dipende da a, c dipende da b.
        var tutte = piano(
                attivita(a, null, "2026-01-01", "2026-01-02", 0, false, List.of()),
                attivita(b, null, "2026-01-03", "2026-01-04", 0, false, List.of(fs(a))),
                attivita(c, null, "2026-01-05", "2026-01-06", 0, false, List.of(fs(b))));

        assertThatCode(() -> PianoAttivita.verificaCollegamenti(tutte, c, List.of(fs(a)))).doesNotThrowAnyException();
        assertThatThrownBy(() -> PianoAttivita.verificaCollegamenti(tutte, a, List.of(fs(a))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> PianoAttivita.verificaCollegamenti(tutte, b, List.of(fs(a), fs(a))))
                .isInstanceOf(ResponseStatusException.class);
        // a dopo c chiude il ciclo a → b → c → a.
        assertThatThrownBy(() -> PianoAttivita.verificaCollegamenti(tutte, a, List.of(fs(c))))
                .isInstanceOf(ResponseStatusException.class);
        // Un id sconosciuto (cancellato altrove) non è un errore.
        assertThatCode(() -> PianoAttivita.verificaCollegamenti(tutte, c, List.of(fs(UUID.randomUUID()))))
                .doesNotThrowAnyException();
    }
}
