package it.civilbeefy.api.cantieri;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Attività del Gantt: filtrate per tenant e per l'ambito dei cantieri dell'utente. */
@Service
public class AttivitaCantiereService {

    private final AttivitaCantiereRepository repository;
    private final CantiereRepository cantieri;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public AttivitaCantiereService(AttivitaCantiereRepository repository, CantiereRepository cantieri,
                                   AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.cantieri = cantieri;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<AttivitaCantiereDto> list(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, siteId, utente);
        return repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderBySortOrderAscStartDateAscNameAsc(tenantId, siteId)
                .stream().map(AttivitaCantiereDto::from).toList();
    }

    /**
     * Upsert idempotente, compatibile con il reinvio dalla outbox. Un'attività che contiene altre attività è un
     * raggruppamento: date e avanzamento si calcolano dai figli, e lo stesso vale per i suoi antenati.
     */
    @Transactional
    public AttivitaCantiereDto upsert(UUID id, AttivitaCantiereDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, input.siteId(), utente);
        var at = clock.instant();
        Map<UUID, AttivitaCantiere> tutte = delCantiere(tenantId, input.siteId());
        AttivitaCantiere a = repository.findByIdAndTenantId(id, tenantId).orElse(null);
        if (a == null) {
            a = new AttivitaCantiere(id, tenantId, input.siteId(), utente, at);
        } else if (!a.getSiteId().equals(input.siteId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Un'attività non cambia cantiere");
        }
        PianoAttivita.verificaPadre(tutte, id, input.parentId());
        PianoAttivita.verificaCollegamenti(tutte, id, input.links());
        verificaPrecedentiDelCantiere(tutte, tenantId, input.siteId(), input.links());
        boolean haFigli = tutte.values().stream().anyMatch(x -> id.equals(x.getParentId()));
        if (haFigli && input.milestone()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Un raggruppamento con sottoattività non può essere una milestone");
        }
        a.aggiorna(input, utente, at);
        a = repository.saveAndFlush(a);
        tutte.put(id, a);
        if (haFigli) {
            ricalcola(a, tutte, utente, at);
        }
        ricalcolaAntenati(a, tutte, utente, at);
        repository.flush();
        return AttivitaCantiereDto.from(a);
    }

    /**
     * Una precedente di un altro cantiere si rifiuta; una cancellata altrove (non più presente) si ignora, così il
     * reinvio dalla outbox non resta bloccato.
     */
    private void verificaPrecedentiDelCantiere(Map<UUID, AttivitaCantiere> tutte, UUID tenantId, UUID siteId,
            java.util.List<Collegamento> links) {
        if (links == null) {
            return;
        }
        for (Collegamento c : links) {
            if (!tutte.containsKey(c.id())
                    && repository.findByIdAndTenantId(c.id(), tenantId)
                            .filter(x -> !x.isDeleted() && !x.getSiteId().equals(siteId)).isPresent()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "La precedente appartiene a un altro cantiere");
            }
        }
    }

    /**
     * Cancellazione logica, idempotente: 204 anche se non esiste o è fuori ambito (non si rivela). Cancellando un
     * raggruppamento si cancellano anche le sue sottoattività e si tolgono i collegamenti che le citavano.
     */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        AttivitaCantiere radice = repository.findByIdAndTenantId(id, tenantId)
                .filter(a -> ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(a.getSiteId()))
                .orElse(null);
        if (radice == null || radice.isDeleted()) {
            return;
        }
        var at = clock.instant();
        Map<UUID, AttivitaCantiere> tutte = delCantiere(tenantId, radice.getSiteId());
        Set<UUID> daCancellare = new HashSet<>(Set.of(id));
        boolean cresciuto = true;
        while (cresciuto) {
            cresciuto = false;
            for (AttivitaCantiere x : tutte.values()) {
                if (x.getParentId() != null && daCancellare.contains(x.getParentId()) && daCancellare.add(x.getId())) {
                    cresciuto = true;
                }
            }
        }
        tutte.values().stream().filter(x -> daCancellare.contains(x.getId())).forEach(x -> x.markDeleted(utente, at));
        tutte.keySet().removeAll(daCancellare);
        tutte.values().forEach(x -> x.rimuoviCollegamenti(daCancellare, utente, at));
        radice.markDeleted(utente, at);
        ricalcolaAntenati(radice, tutte, utente, at);
        repository.flush();
    }

    private Map<UUID, AttivitaCantiere> delCantiere(UUID tenantId, UUID siteId) {
        Map<UUID, AttivitaCantiere> m = new LinkedHashMap<>();
        for (AttivitaCantiere x : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderBySortOrderAscStartDateAscNameAsc(
                tenantId, siteId)) {
            m.put(x.getId(), x);
        }
        return m;
    }

    private void ricalcolaAntenati(AttivitaCantiere a, Map<UUID, AttivitaCantiere> tutte, String utente, Instant at) {
        UUID corrente = a.getParentId();
        Set<UUID> visti = new HashSet<>();
        while (corrente != null && visti.add(corrente)) {
            AttivitaCantiere padre = tutte.get(corrente);
            if (padre == null) {
                return;
            }
            ricalcola(padre, tutte, utente, at);
            corrente = padre.getParentId();
        }
    }

    private void ricalcola(AttivitaCantiere gruppo, Map<UUID, AttivitaCantiere> tutte, String utente, Instant at) {
        List<AttivitaCantiere> figli = new ArrayList<>();
        for (AttivitaCantiere x : tutte.values()) {
            if (gruppo.getId().equals(x.getParentId())) {
                figli.add(x);
            }
        }
        if (figli.isEmpty()) {
            return;
        }
        var d = PianoAttivita.derivati(figli);
        gruppo.impostaDerivati(d.inizio(), d.fine(), d.avanzamento(), utente, at);
    }

    private void verificaAmbito(UUID tenantId, UUID siteId, String utente) {
        // L'ambito «tutti» non verifica l'esistenza: il cantiere deve essere dell'azienda e non cancellato. Senza questo
        // controllo la chiave esterna (che non passa dalla RLS) accetterebbe il cantiere di un'altra azienda.
        boolean esiste = cantieri.findByIdAndTenantId(siteId, tenantId).filter(c -> !c.isDeleted()).isPresent();
        if (!esiste || !ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }
}
