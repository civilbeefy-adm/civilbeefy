package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Elenco materiali (voce 1.14a), unico per azienda. Le quantità caricate si sommano dai movimenti dei soli cantieri
 * visibili all'utente; il costo unitario lo vede solo chi ha l'elenco materiali.
 */
@Service
public class MaterialeService {

    static final String ELENCO_VIEW = "materiali-elenco:view";
    static final String ELENCO_EDIT = "materiali-elenco:edit";
    private static final String TIPO_CANTIERE = "cantiere";

    private final MaterialeRepository repository;
    private final DdtRepository ddt;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public MaterialeService(MaterialeRepository repository, DdtRepository ddt, AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.ddt = ddt;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    /** Elenco per nome, con la quantità caricata nei cantieri visibili o in quello indicato. */
    @Transactional(readOnly = true)
    public List<MaterialeDto> elenco(UUID siteId, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        List<MaterialeRepository.Quantita> quantita;
        if (siteId != null) {
            if (!ddt.cantiereEsiste(tenantId, siteId) || !ambito.consente(siteId)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
            }
            quantita = repository.quantita(tenantId, false, List.of(siteId));
        } else if (ambito instanceof AmbitoRisorse.Insieme insieme) {
            quantita = repository.quantita(tenantId, false, DdtService.nonVuoto(insieme.id()));
        } else {
            quantita = repository.quantita(tenantId, true, DdtService.nonVuoto(Set.of()));
        }
        Map<String, BigDecimal> perMateriale = quantita.stream().collect(Collectors.toMap(
                MaterialeRepository.Quantita::getMaterialId, MaterialeRepository.Quantita::getQuantity));
        boolean costi = autorita.contains(ELENCO_VIEW) || autorita.contains(ELENCO_EDIT);
        return repository.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId).stream()
                .map(m -> MaterialeDto.from(m, costi, perMateriale.get(m.getId().toString())))
                .toList();
    }

    /** Upsert idempotente; un nome già usato da un altro materiale attivo risponde 409. */
    @Transactional
    public MaterialeDto upsert(UUID id, MaterialeDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.attivoPerNome(tenantId, input.name().strip()).filter(m -> !m.getId().equals(id)).ifPresent(m -> {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Esiste già un materiale «" + m.getName() + "»");
        });
        Instant at = clock.instant();
        Materiale m = repository.findByIdAndTenantId(id, tenantId).orElseGet(() -> new Materiale(id, tenantId, utente, at));
        m.scrivi(input, utente, at);
        Materiale salvato = repository.saveAndFlush(m);
        return MaterialeDto.from(salvato, true, null);
    }

    /** Cancellazione logica, ripetibile; i movimenti già registrati restano. */
    @Transactional
    public void cancella(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        Materiale m = repository.findByIdAndTenantId(id, tenantId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Materiale non trovato"));
        if (!m.isDeleted()) {
            m.cancella(utente, clock.instant());
        }
    }
}
