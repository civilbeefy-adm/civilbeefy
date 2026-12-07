package it.civilbeefy.api.cantieri;

import java.time.Clock;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Calendario lavorativo dei cantieri: filtrato per tenant e per l'ambito dei cantieri dell'utente. */
@Service
public class CalendarioCantiereService {

    private final CalendarioCantiereRepository repository;
    private final CantiereRepository cantieri;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public CalendarioCantiereService(CalendarioCantiereRepository repository, CantiereRepository cantieri,
                                     AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.cantieri = cantieri;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    /** Il calendario del cantiere, o quello predefinito se non è mai stato modificato. */
    @Transactional(readOnly = true)
    public CalendarioCantiereDto get(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, siteId, utente);
        return repository.findByIdAndTenantId(siteId, tenantId).map(CalendarioCantiereDto::from).orElseGet(() -> CalendarioCantiereDto.predefinito(siteId));
    }

    /** Upsert idempotente: l'id del calendario è quello del cantiere. */
    @Transactional
    public CalendarioCantiereDto upsert(UUID siteId, CalendarioCantiereDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaAmbito(tenantId, siteId, utente);
        var at = clock.instant();
        CalendarioCantiere c = repository.findByIdAndTenantId(siteId, tenantId)
                .orElseGet(() -> new CalendarioCantiere(siteId, tenantId, utente, at));
        c.aggiorna(input, utente, at);
        return CalendarioCantiereDto.from(repository.saveAndFlush(c));
    }

    private void verificaAmbito(UUID tenantId, UUID siteId, String utente) {
        boolean esiste = cantieri.findByIdAndTenantId(siteId, tenantId).filter(c -> !c.isDeleted()).isPresent();
        if (!esiste || !ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }
}
