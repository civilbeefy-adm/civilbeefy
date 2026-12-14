package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ore delle macchine (voce 1.16c). Le segna chi tiene il registro delle ore ({@code attrezzature-ore:edit}) o chi
 * compila il rapportino del giorno ({@code rapportini-giorno:edit}), sui cantieri del suo ambito e solo per i mezzi
 * con scheda che stanno su quel cantiere. Una riga per mezzo e giorno: se arriva un secondo invio per lo stesso mezzo
 * e giorno con un altro id (due dispositivi offline), aggiorna la riga che c'è già e vale l'ultimo.
 */
@Service
public class OraMacchinaService {

    private static final long GIORNI_MASSIMI = 366;

    private final OraMacchinaRepository repository;
    private final AttrezzaturaRepository attrezzature;
    private final AssegnazioneRepository assegnazioni;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public OraMacchinaService(OraMacchinaRepository repository, AttrezzaturaRepository attrezzature,
                              AssegnazioneRepository assegnazioni, AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.attrezzature = attrezzature;
        this.assegnazioni = assegnazioni;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    /** Ore di un cantiere tra due date (comprese), per giorno. */
    @Transactional(readOnly = true)
    public List<OraMacchinaDto> elenco(UUID siteId, LocalDate dal, LocalDate al, String utente) {
        UUID tenantId = ContestoTenant.require();
        if (al.isBefore(dal) || dal.plusDays(GIORNI_MASSIMI).isBefore(al)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Periodo non valido (al massimo un anno)");
        }
        controllaCantiere(tenantId, siteId, utente, HttpStatus.NOT_FOUND);
        return repository.findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(tenantId,
                siteId, dal, al).stream().map(OraMacchinaDto::from).toList();
    }

    /** Upsert idempotente, compatibile con il reinvio dalla outbox. */
    @Transactional
    public OraMacchinaDto upsert(UUID id, OraMacchinaDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        controllaCantiere(tenantId, input.siteId(), utente, HttpStatus.UNPROCESSABLE_ENTITY);
        Attrezzatura mezzo = attrezzature.findByIdAndTenantId(input.equipmentId(), tenantId)
                .filter(a -> !a.isDeleted())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Attrezzatura non trovata"));
        if (!mezzo.isDetailed() || !sulCantiere(tenantId, mezzo, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Le ore si segnano solo per i mezzi con scheda che stanno su questo cantiere");
        }
        Instant at = clock.instant();
        Optional<OraMacchina> perId = repository.findByIdAndTenantId(id, tenantId);
        OraMacchina riga;
        if (perId.isPresent()) {
            riga = perId.get();
            if (riga.isDeleted()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Queste ore sono già state cancellate");
            }
            if (!riga.getEquipmentId().equals(input.equipmentId()) || !riga.getWorkDate().equals(input.workDate())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Mezzo e giorno non si cambiano: cancella le ore e segnale di nuovo");
            }
        } else {
            riga = repository.findFirstByTenantIdAndEquipmentIdAndWorkDateAndDeletedAtIsNull(tenantId,
                            input.equipmentId(), input.workDate())
                    .orElseGet(() -> new OraMacchina(id, tenantId, input.equipmentId(), input.workDate(), utente, at));
        }
        riga.segna(input.siteId(), input.hours(), input.source() == null ? "register" : input.source(),
                input.notes(), utente, at);
        return OraMacchinaDto.from(repository.saveAndFlush(riga));
    }

    /** Cancellazione logica, idempotente, sui cantieri del proprio ambito. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(o -> !o.isDeleted()).ifPresent(o -> {
            controllaCantiere(tenantId, o.getSiteId(), utente, HttpStatus.NOT_FOUND);
            o.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }

    private void controllaCantiere(UUID tenantId, UUID siteId, String utente, HttpStatus errore) {
        if (!attrezzature.esisteCantiere(tenantId, siteId)
                || !ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE).consente(siteId)) {
            throw new ResponseStatusException(errore, "Cantiere non trovato");
        }
    }

    /** Di proprietà: caricato sul cantiere; a noleggio o acquistato: registrato per quel cantiere. */
    private boolean sulCantiere(UUID tenantId, Attrezzatura mezzo, UUID siteId) {
        return mezzo.isProprieta()
                ? assegnazioni.findFirstByTenantIdAndEquipmentIdAndSiteIdAndDeletedAtIsNull(tenantId, mezzo.getId(),
                        siteId).isPresent()
                : siteId.equals(mezzo.getSiteId());
    }
}
