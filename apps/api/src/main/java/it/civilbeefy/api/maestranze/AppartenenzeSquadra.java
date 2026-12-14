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
 * Chi è in quale squadra in un giorno (voce 1.12o, ADR 0062). È l'unico punto da cui ore, rapportini, compiti ed
 * elenco personale ricavano la squadra di una persona e, per la ditta, il suo cantiere: la squadra è l'entità di
 * 1.12m, non più «chi punta al caposquadra X».
 */
@Component
public class AppartenenzeSquadra {

    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");

    /**
     * La squadra di una persona in un giorno. {@code leaderId} è nullo se la squadra non ha ancora un caposquadra
     * (voce 1.12p); {@code validUntil} è nullo se il periodo è aperto.
     */
    public record Squadra(UUID squadId, String nome, UUID siteId, UUID leaderId, LocalDate validFrom,
                          LocalDate validUntil) {

        static Squadra from(MembroSquadraRepository.Appartenenza a) {
            return new Squadra(UUID.fromString(a.getSquadId()), a.getSquadName(), UUID.fromString(a.getSiteId()),
                    a.getLeaderId() == null ? null : UUID.fromString(a.getLeaderId()), a.getValidFrom(), a.getValidUntil());
        }
    }

    private final MembroSquadraRepository repository;
    private final Clock clock;

    public AppartenenzeSquadra(MembroSquadraRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /** Oggi per l'azienda (Europe/Rome). */
    public LocalDate oggi() {
        return LocalDate.now(clock.withZone(FUSO));
    }

    /** La squadra di ogni persona che oggi ne ha una, per persona. */
    public Map<UUID, Squadra> perPersona(UUID tenantId, LocalDate giorno) {
        Map<UUID, Squadra> perPersona = new HashMap<>();
        for (MembroSquadraRepository.Appartenenza a : repository.appartenenze(tenantId, giorno)) {
            perPersona.put(UUID.fromString(a.getWorkerId()), Squadra.from(a));
        }
        return perPersona;
    }

    public Optional<Squadra> di(UUID tenantId, UUID workerId, LocalDate giorno) {
        return repository.appartenenzaDi(tenantId, workerId, giorno).map(Squadra::from);
    }

    /**
     * Vero se {@code capo} guida la squadra in cui {@code persona} sta quel giorno (anche se la persona è lui):
     * è ciò che dà al caposquadra il diritto di scrivere le ore e gli esiti della sua squadra.
     */
    public boolean guidaLaSquadraDi(UUID tenantId, UUID capo, UUID persona, LocalDate giorno) {
        Optional<Squadra> sua = di(tenantId, persona, giorno);
        return sua.isPresent() && capo.equals(sua.get().leaderId());
    }
}
