package it.civilbeefy.api.maestranze;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Squadre di cantiere e loro membri (voce 1.12m, ADR 0060). Regole confermate da Alex il 14/12/2026: una persona sta
 * in una sola squadra al giorno; una squadra non cambia cantiere (se ne crea una nuova); in squadra c'è solo il
 * personale della ditta (subappalto e cottimo restano fuori). Ogni operazione rispetta l'ambito dei cantieri
 * dell'utente (ruoli con dati «assegnati»): fuori ambito la squadra non si vede e non si tocca.
 */
@Service
public class SquadraService {

    private static final String TIPO_CANTIERE = "cantiere";

    private final SquadraRepository squadre;
    private final MembroSquadraRepository membri;
    private final PersonaRepository persone;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public SquadraService(SquadraRepository squadre, MembroSquadraRepository membri, PersonaRepository persone,
                          AmbitiDati ambiti, Clock clock) {
        this.squadre = squadre;
        this.membri = membri;
        this.persone = persone;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<SquadraDto> list(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        return squadre.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId).stream()
                .filter(s -> ambito.consente(s.getSiteId())).map(SquadraDto::from).toList();
    }

    @Transactional(readOnly = true)
    public List<MembroSquadraDto> listMembri(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        var visibili = squadre.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId).stream()
                .filter(s -> ambito.consente(s.getSiteId())).map(Squadra::getId).collect(java.util.stream.Collectors.toSet());
        return membri.findByTenantIdAndDeletedAtIsNullOrderByValidFromAsc(tenantId).stream()
                .filter(m -> visibili.contains(m.getSquadId())).map(MembroSquadraDto::from).toList();
    }

    /**
     * Upsert idempotente. Cantiere e caposquadra devono essere di questa azienda (le chiavi esterne non applicano la
     * RLS, quindi si verifica qui). Il caposquadra è facoltativo (voce 1.12p): senza, la squadra non ha chi la guida.
     * Il caposquadra entra in squadra come membro «leader» dal giorno in cui lo diventa.
     */
    @Transactional
    public SquadraDto upsert(UUID id, SquadraDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Squadra esistente = squadre.findByIdAndTenantId(id, tenantId).orElse(null);
        if (esistente != null && !nellAmbito(tenantId, utente, esistente.getSiteId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Squadra non trovata");
        }
        if (!nellAmbito(tenantId, utente, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
        if (esistente != null && !esistente.getSiteId().equals(input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Una squadra non cambia cantiere: creane una nuova");
        }
        if (!squadre.esisteCantiere(tenantId, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
        if (input.leaderId() != null) {
            Persona capo = persone.findByIdAndTenantId(input.leaderId(), tenantId).filter(p -> !p.isDeleted())
                    .orElse(null);
            if (capo == null || !capo.isTeamLeader() || !capo.isActive() || !"company".equals(capo.getKind())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Caposquadra non valido");
            }
        }
        var at = clock.instant();
        Squadra s = esistente != null ? esistente : new Squadra(id, tenantId, input.siteId(), utente, at);
        s.aggiorna(input, utente, at);
        squadre.saveAndFlush(s);
        if (s.isActive()) {
            assicuraCaposquadra(s, utente);
        } else {
            // Una squadra disattivata libera i suoi membri: i periodi aperti finiscono ieri, così le persone possono
            // entrare subito in una squadra nuova (una sola squadra al giorno).
            chiudiPeriodiAperti(s, utente);
        }
        return SquadraDto.from(s);
    }

    private void assicuraCaposquadra(Squadra s, String utente) {
        UUID tenantId = s.getTenantId();
        LocalDate oggi = LocalDate.now(clock);
        var at = clock.instant();
        var dellaSquadra = membri.findByTenantIdAndSquadIdAndDeletedAtIsNull(tenantId, s.getId());
        if (s.getLeaderId() == null) { // senza caposquadra: chi la guidava esce dal ruolo (e dalla squadra)
            for (MembroSquadra m : dellaSquadra) {
                if ("leader".equals(m.getRole())) {
                    chiudiOCancella(m, oggi, utente, at);
                }
            }
            membri.flush();
            return;
        }
        boolean aperto = dellaSquadra.stream().anyMatch(m -> "leader".equals(m.getRole())
                && m.getWorkerId().equals(s.getLeaderId()) && (m.getValidUntil() == null || !m.getValidUntil().isBefore(oggi)));
        if (aperto) {
            return;
        }
        // Il vecchio caposquadra esce dal ruolo (resta in squadra come operaio se si vuole: lo decide l'ufficio).
        for (MembroSquadra m : dellaSquadra) {
            if ("leader".equals(m.getRole())) {
                chiudiOCancella(m, oggi, utente, at);
            }
        }
        membri.flush();
        MembroSquadra nuovo = dellaSquadra.stream().filter(m -> m.getWorkerId().equals(s.getLeaderId())
                && !m.isDeleted() && (m.getValidUntil() == null || !m.getValidUntil().isBefore(oggi))).findFirst()
                .orElse(null);
        if (nuovo != null) { // era già in squadra come operaio: diventa caposquadra
            nuovo.aggiorna(s.getId(), s.getLeaderId(), nuovo.getValidFrom(), nuovo.getValidUntil(), "leader", utente,
                    at);
            membri.saveAndFlush(nuovo);
            return;
        }
        verificaPeriodo(tenantId, s.getLeaderId(), null, oggi, null);
        MembroSquadra m = new MembroSquadra(UUID.randomUUID(), tenantId, utente, at);
        m.aggiorna(s.getId(), s.getLeaderId(), oggi, null, "leader", utente, at);
        membri.saveAndFlush(m);
    }

    /** Chiude i periodi ancora aperti dei membri di una squadra (ieri; se iniziavano oggi o dopo, spariscono). */
    private void chiudiPeriodiAperti(Squadra s, String utente) {
        LocalDate oggi = LocalDate.now(clock);
        var at = clock.instant();
        membri.findByTenantIdAndSquadIdAndDeletedAtIsNull(s.getTenantId(), s.getId())
                .forEach(m -> chiudiOCancella(m, oggi, utente, at));
        membri.flush();
    }

    /** Se il periodo è ancora aperto oggi lo chiude ieri, oppure lo cancella se non ha giorni prima di oggi. */
    private static void chiudiOCancella(MembroSquadra m, LocalDate oggi, String utente, java.time.Instant at) {
        if (m.getValidUntil() != null && m.getValidUntil().isBefore(oggi)) {
            return;
        }
        if (m.getValidFrom().isBefore(oggi)) {
            m.chiudi(oggi.minusDays(1), utente, at);
        } else {
            m.markDeleted(utente, at);
        }
    }

    /** Cancellazione logica, idempotente: toglie anche i membri della squadra. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        squadre.findByIdAndTenantId(id, tenantId).filter(s -> nellAmbito(tenantId, utente, s.getSiteId()))
                .ifPresent(s -> {
            var at = clock.instant();
            membri.findByTenantIdAndSquadIdAndDeletedAtIsNull(tenantId, id).forEach(m -> m.markDeleted(utente, at));
            s.markDeleted(utente, at);
        });
        membri.flush();
        squadre.flush();
    }

    /** Upsert idempotente di un'appartenenza. */
    @Transactional
    public MembroSquadraDto upsertMembro(UUID id, MembroSquadraDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Squadra s = squadre.findByIdAndTenantId(input.squadId(), tenantId).filter(x -> !x.isDeleted()).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Squadra non trovata"));
        if (!nellAmbito(tenantId, utente, s.getSiteId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Squadra non trovata");
        }
        Persona p = persone.findByIdAndTenantId(input.workerId(), tenantId).filter(x -> !x.isDeleted()).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Persona non trovata"));
        if (!"company".equals(p.getKind())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "In squadra c'è solo il personale della ditta");
        }
        if ("leader".equals(input.role()) && !p.getId().equals(s.getLeaderId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Il caposquadra della squadra è un'altra persona");
        }
        verificaPeriodo(tenantId, input.workerId(), id, input.validFrom(), input.validUntil());
        var at = clock.instant();
        MembroSquadra esistente = membri.findByIdAndTenantId(id, tenantId).orElse(null);
        // Anche la squadra in cui la riga si trova ora deve essere nell'ambito: non si sposta un'appartenenza altrui.
        if (esistente != null && !squadre.findByIdAndTenantId(esistente.getSquadId(), tenantId)
                .map(x -> nellAmbito(tenantId, utente, x.getSiteId())).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Appartenenza non trovata");
        }
        MembroSquadra m = esistente != null ? esistente : new MembroSquadra(id, tenantId, utente, at);
        m.aggiorna(input.squadId(), input.workerId(), input.validFrom(), input.validUntil(), input.role(), utente, at);
        return MembroSquadraDto.from(membri.saveAndFlush(m));
    }

    /** Il cantiere è nell'ambito dei dati dell'utente (ruoli «tutti» o «assegnati»). */
    private boolean nellAmbito(UUID tenantId, String utente, UUID siteId) {
        return ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId);
    }

    /** Una persona sta in una sola squadra al giorno: i periodi non si sovrappongono. */
    private void verificaPeriodo(UUID tenantId, UUID workerId, UUID escludiId, LocalDate dal, LocalDate al) {
        boolean sovrapposto = membri.findByTenantIdAndWorkerIdAndDeletedAtIsNull(tenantId, workerId).stream()
                .anyMatch(m -> !m.getId().equals(escludiId) && m.siSovrappone(dal, al));
        if (sovrapposto) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "La persona è già in una squadra in quei giorni: chiudi prima l'appartenenza precedente");
        }
    }

    /** Cancellazione logica, idempotente. */
    @Transactional
    public void deleteMembro(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        membri.findByIdAndTenantId(id, tenantId)
                .filter(m -> squadre.findByIdAndTenantId(m.getSquadId(), tenantId)
                        .map(s -> nellAmbito(tenantId, utente, s.getSiteId())).orElse(false))
                .ifPresent(m -> m.markDeleted(utente, clock.instant()));
        membri.flush();
    }
}
