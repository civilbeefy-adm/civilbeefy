package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Fatture di manutenzione dei mezzi (voce 1.16e, docs/moduli/fornitori.md). Le caricano Manager, Amministrativo e
 * Proprietà (voce «Fatture manutenzioni», {@code fornitori-fatture}); una riga per mezzo del parco, di proprietà o a
 * noleggio (decisioni 9 e 11). Una riga può chiudere la segnalazione aperta del mezzo con il suo costo (decisione 12) e
 * aggiornare la «prossima manutenzione». Nella scheda del mezzo le vede anche chi non ha la voce, senza importi
 * (decisione 10).
 */
@Service
public class FatturaManutenzioneService {

    static final String VIEW = "fornitori-fatture:view";
    static final String EDIT = "fornitori-fatture:edit";

    private final FatturaManutenzioneRepository repository;
    private final AttrezzaturaRepository attrezzature;
    private final SegnalazioneService segnalazioni;
    private final SegnalazioneRepository segnalazioniAperte;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public FatturaManutenzioneService(FatturaManutenzioneRepository repository, AttrezzaturaRepository attrezzature,
                                      SegnalazioneService segnalazioni, SegnalazioneRepository segnalazioniAperte,
                                      AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.attrezzature = attrezzature;
        this.segnalazioni = segnalazioni;
        this.segnalazioniAperte = segnalazioniAperte;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    static boolean vedeImporti(Set<String> autorita) {
        return autorita.contains(VIEW) || autorita.contains(EDIT);
    }

    @Transactional(readOnly = true)
    public List<FatturaManutenzioneDto> elenco() {
        return repository.findByTenantIdAndDeletedAtIsNullOrderByInvoiceDateDescCreatedAtDesc(ContestoTenant.require())
                .stream().map(FatturaManutenzioneDto::from).toList();
    }

    /** Segnalazioni non ancora chiuse dei mezzi, da collegare a una riga della fattura (decisione 12). */
    @Transactional(readOnly = true)
    public List<FatturaManutenzioneDto.SegnalazioneAperta> segnalazioniAperte() {
        return segnalazioniAperte.findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(ContestoTenant.require())
                .stream().filter(Segnalazione::isAperta)
                .map(x -> new FatturaManutenzioneDto.SegnalazioneAperta(x.getId(), x.getEquipmentId(), x.getKind(),
                        x.getDescription(), x.getCreatedAt())).toList();
    }

    /**
     * Upsert idempotente (reinvio dalla outbox). I mezzi devono essere del parco dell'azienda e non cancellati; le
     * segnalazioni collegate si chiudono una volta sola, quelle già chiuse restano com'erano.
     */
    @Transactional
    public FatturaManutenzioneDto upsert(UUID id, FatturaManutenzioneDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Instant at = clock.instant();
        Optional<FatturaManutenzione> esistente = repository.findByIdAndTenantId(id, tenantId);
        if (esistente.filter(FatturaManutenzione::isDeleted).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La fattura è stata cancellata");
        }
        Set<UUID> righe = new HashSet<>();
        Map<UUID, Attrezzatura> mezzi = new java.util.HashMap<>();
        for (FatturaManutenzioneDto.Riga r : input.lines()) {
            if (!righe.add(r.id())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Righe con lo stesso id");
            }
            mezzi.computeIfAbsent(r.equipmentId(), idMezzo -> attrezzature.findByIdAndTenantId(idMezzo, tenantId)
                    .filter(a -> !a.isDeleted())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                            "Mezzo non trovato")));
        }
        FatturaManutenzione f = esistente.orElseGet(() -> new FatturaManutenzione(id, tenantId, utente, at));
        f.scrivi(input, utente, at);
        FatturaManutenzione salvata = repository.saveAndFlush(f);
        for (FatturaManutenzioneDto.Riga r : salvata.getLines()) {
            Attrezzatura mezzo = mezzi.get(r.equipmentId());
            if (r.reportId() != null) {
                segnalazioni.chiudiDaFattura(tenantId, r.reportId(), mezzo, r.description(), r.taxableAmount(),
                        utente, at);
            }
            mezzo.prossimaManutenzione(r.nextMaintenanceDue(), utente, at);
        }
        attrezzature.flush();
        return FatturaManutenzioneDto.from(salvata);
    }

    /** Cancellazione logica, idempotente. Le segnalazioni chiuse e le date del mezzo restano come sono. */
    @Transactional
    public void delete(UUID id, String utente) {
        repository.findByIdAndTenantId(id, ContestoTenant.require()).ifPresent(f -> f.markDeleted(utente,
                clock.instant()));
        repository.flush();
    }

    /**
     * Riga «Manutenzioni» della scheda di un mezzo: le righe delle fatture di quel mezzo, con l'importo solo per chi ha
     * la voce «Fatture manutenzioni». Il mezzo deve essere visibile come nell'elenco del parco (di proprietà, o noleggio
     * di un cantiere dell'ambito dell'utente).
     */
    @Transactional(readOnly = true)
    public List<FatturaManutenzioneDto.VoceMezzo> delMezzo(UUID idMezzo, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Attrezzatura mezzo = attrezzature.findByIdAndTenantId(idMezzo, tenantId).filter(a -> !a.isDeleted())
                .filter(a -> a.isProprieta() || vedeImporti(autorita) || ambiti.risorseVisibili(tenantId, utente,
                        AttrezzaturaService.TIPO_CANTIERE).consente(a.getSiteId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Mezzo non trovato"));
        boolean importi = vedeImporti(autorita);
        List<FatturaManutenzioneDto.VoceMezzo> voci = new ArrayList<>();
        for (FatturaManutenzione f : repository.delMezzo(tenantId, "[{\"equipmentId\":\"" + mezzo.getId() + "\"}]")) {
            for (FatturaManutenzioneDto.Riga r : f.getLines()) {
                if (mezzo.getId().equals(r.equipmentId())) {
                    voci.add(new FatturaManutenzioneDto.VoceMezzo(f.getId(), f.getInvoiceDate(), f.getSupplierName(),
                            f.getInvoiceNumber(), r.kind(), r.description(), importi ? r.taxableAmount() : null));
                }
            }
        }
        return voci;
    }
}
