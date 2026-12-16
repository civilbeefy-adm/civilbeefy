package it.civilbeefy.api.maestranze;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Component;

/**
 * Chi è in quale squadra (voce 1.12q, ADR 0066). È l'unico punto da cui ore, compiti ed elenco personale ricavano la
 * squadra di una persona e, per la ditta, il suo cantiere. La squadra è il caposquadra con le persone che lo hanno come
 * caposquadra: il suo id è quello del caposquadra. Vale la situazione di oggi, tranne il diritto del caposquadra sui
 * giorni passati, che si legge da {@code team_leader_history} (V38).
 */
@Component
public class AppartenenzeSquadra {

    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    /**
     * La squadra di una persona: {@code squadId} e {@code leaderId} sono l'id del caposquadra, il nome è «Squadra di
     * …», cantiere e periodo sono quelli del caposquadra ({@code validUntil} nullo se aperto).
     */
    public record Squadra(UUID squadId, String nome, UUID siteId, UUID leaderId, LocalDate validFrom,
                          LocalDate validUntil) {

        static Squadra from(PersonaRepository.Appartenenza a) {
            UUID capo = UUID.fromString(a.getLeaderId());
            return new Squadra(capo, nome(a.getLeaderName()), UUID.fromString(a.getSiteId()), capo, a.getValidFrom(),
                    a.getValidUntil());
        }

        /** «Squadra di Mario Rossi». */
        public static String nome(String caposquadra) {
            return "Squadra di " + caposquadra.strip();
        }
    }

    private final PersonaRepository repository;
    private final Clock clock;

    public AppartenenzeSquadra(PersonaRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /** Oggi per l'azienda (Europe/Rome). */
    public LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }

    /** La squadra di ogni persona che ne ha una, per persona. */
    public Map<UUID, Squadra> perPersona(UUID tenantId, LocalDate giorno) {
        Map<UUID, Squadra> perPersona = new HashMap<>();
        for (PersonaRepository.Appartenenza a : repository.appartenenze(tenantId)) {
            perPersona.put(UUID.fromString(a.getWorkerId()), Squadra.from(a));
        }
        return perPersona;
    }

    public Optional<Squadra> di(UUID tenantId, UUID workerId, LocalDate giorno) {
        return repository.appartenenzaDi(tenantId, workerId).map(Squadra::from);
    }

    /**
     * Vero se {@code capo} guida la squadra in cui {@code persona} stava quel giorno (anche se la persona è lui): è
     * ciò che dà al caposquadra il diritto di scrivere le ore e gli esiti della sua squadra. Per oggi e i giorni dopo
     * vale la squadra di oggi; per i giorni passati lo storico, così chi cambia squadra non porta con sé il passato.
     */
    public boolean guidaLaSquadraDi(UUID tenantId, UUID capo, UUID persona, LocalDate giorno) {
        if (giorno != null && giorno.isBefore(oggi())) {
            return repository.guidavaIl(tenantId, capo, persona, giorno);
        }
        Optional<Squadra> sua = di(tenantId, persona, giorno);
        return sua.isPresent() && capo.equals(sua.get().leaderId());
    }
}
