package it.civilbeefy.api.contabilita;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Costi scritti a mano (voce 1.17a), per i cantieri nell'ambito dell'utente. */
@Service
public class CostoCantiereService {

    private final CostoCantiereRepository repository;
    private final VerificheContabilita verifiche;
    private final Clock clock;

    public CostoCantiereService(CostoCantiereRepository repository, VerificheContabilita verifiche, Clock clock) {
        this.repository = repository;
        this.verifiche = verifiche;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<CostoCantiereDto> elenco(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = verifiche.ambito(tenantId, utente);
        List<CostoCantiere> righe = siteId == null
                ? repository.findByTenantIdAndDeletedAtIsNullOrderByCostDateDesc(tenantId)
                : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByCostDateDesc(tenantId, siteId);
        return righe.stream().filter(c -> ambito.consente(c.getSiteId())).map(CostoCantiereDto::from).toList();
    }

    /** Upsert idempotente; con {@code versioneAttesa} una modifica partita da una copia vecchia risponde 409. */
    @Transactional
    public CostoCantiereDto upsert(UUID id, CostoCantiereDto.Input input, Long versioneAttesa, String utente) {
        UUID tenantId = ContestoTenant.require();
        CostoCantiere esistente = repository.findByIdAndTenantId(id, tenantId).orElse(null);
        if (esistente != null) {
            verifiche.recordVisibile(tenantId, esistente.getSiteId(), utente);
            if (versioneAttesa != null && versioneAttesa != esistente.getVersion() && !esistente.isDeleted()) {
                throw new ConflittoVersioneException(CostoCantiereDto.from(esistente));
            }
        }
        verifiche.cantiereVisibile(tenantId, input.siteId(), utente);
        verifiche.voceWbs(tenantId, input.siteId(), input.wbsTaskId());
        Instant at = clock.instant();
        CostoCantiere c = esistente != null ? esistente : new CostoCantiere(id, tenantId, utente, at);
        c.aggiorna(input, utente, at);
        return CostoCantiereDto.from(repository.saveAndFlush(c));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste o è già cancellato. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(c -> !c.isDeleted()).ifPresent(c -> {
            verifiche.recordVisibile(tenantId, c.getSiteId(), utente);
            c.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }
}
