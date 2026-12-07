package it.civilbeefy.api.cantieri;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Baseline dei cantieri: filtrate per tenant e per l'ambito dei cantieri dell'utente. */
@Service
public class BaselineCantiereService {

    /** Oltre questo numero per cantiere si chiede di eliminarne qualcuna: il confronto resta leggibile. */
    static final int MASSIMO_PER_CANTIERE = 20;

    private final BaselineCantiereRepository repository;
    private final CantiereRepository cantieri;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public BaselineCantiereService(BaselineCantiereRepository repository, CantiereRepository cantieri,
                                   AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.cantieri = cantieri;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<BaselineCantiereDto> list(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, siteId, utente);
        return repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByCreatedAtAsc(tenantId, siteId).stream()
                .map(BaselineCantiereDto::from).toList();
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @Transactional
    public BaselineCantiereDto upsert(UUID id, BaselineCantiereDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, input.siteId(), utente);
        var at = clock.instant();
        BaselineCantiere b = repository.findByIdAndTenantId(id, tenantId).orElse(null);
        if (b == null) {
            if (repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByCreatedAtAsc(tenantId, input.siteId())
                    .size() >= MASSIMO_PER_CANTIERE) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Ogni cantiere può avere al massimo " + MASSIMO_PER_CANTIERE + " baseline: eliminane qualcuna");
            }
            b = new BaselineCantiere(id, tenantId, input.siteId(), utente, at);
        } else if (!b.getSiteId().equals(input.siteId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Una baseline non cambia cantiere");
        }
        b.aggiorna(input, utente, at);
        return BaselineCantiereDto.from(repository.saveAndFlush(b));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste o è fuori ambito (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId)
                .filter(b -> ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(b.getSiteId()))
                .ifPresent(b -> b.markDeleted(utente, clock.instant()));
    }

    private void verificaAmbito(UUID tenantId, UUID siteId, String utente) {
        boolean esiste = cantieri.findByIdAndTenantId(siteId, tenantId).filter(c -> !c.isDeleted()).isPresent();
        if (!esiste || !ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }
}
