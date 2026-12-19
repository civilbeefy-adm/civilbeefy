package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.util.UUID;

import it.civilbeefy.api.condiviso.CalendariCantieri;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Come si segnano le ore dei mezzi su un cantiere (voce 1.16l): sui cantieri dell'ambito dell'utente, come le ore.
 * Senza riga salvata vale «ogni giorno».
 */
@Service
public class ImpostazioneOreService {

    private final ImpostazioneOreRepository repository;
    private final OraMacchinaService ore;
    private final CalendariCantieri calendari;
    private final Clock clock;

    public ImpostazioneOreService(ImpostazioneOreRepository repository, OraMacchinaService ore,
                                  CalendariCantieri calendari, Clock clock) {
        this.repository = repository;
        this.ore = ore;
        this.calendari = calendari;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ImpostazioneOreDto get(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        ore.controllaCantiere(tenantId, siteId, utente, HttpStatus.NOT_FOUND);
        var salvata = repository.findByIdAndTenantIdAndDeletedAtIsNull(siteId, tenantId);
        return ImpostazioneOreDto.di(siteId, salvata.map(ImpostazioneOre::getMode).orElse(ImpostazioneOre.GIORNALIERO),
                salvata.map(ImpostazioneOre::getVersion).orElse(0L), calendari.perCantiere(tenantId, siteId));
    }

    /** Upsert idempotente: l'id dell'impostazione è quello del cantiere. */
    @Transactional
    public ImpostazioneOreDto upsert(UUID siteId, ImpostazioneOreDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        ore.controllaCantiere(tenantId, siteId, utente, HttpStatus.NOT_FOUND);
        var at = clock.instant();
        ImpostazioneOre i = repository.findByIdAndTenantId(siteId, tenantId)
                .orElseGet(() -> new ImpostazioneOre(siteId, tenantId, utente, at));
        i.aggiorna(input.mode(), utente, at);
        i = repository.saveAndFlush(i);
        return ImpostazioneOreDto.di(siteId, i.getMode(), i.getVersion(), calendari.perCantiere(tenantId, siteId));
    }
}
