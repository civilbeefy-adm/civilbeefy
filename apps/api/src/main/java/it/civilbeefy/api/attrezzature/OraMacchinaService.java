package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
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
 * Ore delle macchine (voce 1.16c). Le segna chi tiene il registro delle ore ({@code attrezzature-ore:edit}) o chi
 * compila il rapportino del giorno ({@code rapportini-giorno:edit}), sui cantieri del suo ambito e solo per i mezzi
 * con scheda che stanno su quel cantiere. Una riga per mezzo e giorno: se arriva un secondo invio per lo stesso mezzo
 * e giorno con un altro id (due dispositivi offline), aggiorna la riga che c'è già e vale l'ultimo.
 *
 * <p>Voce 1.16g (decisione 20 di Alex del 16/12/2026): le ore scritte da chi non ha {@code equipment-hours:approve}
 * (il caposquadra) sono una proposta «in attesa di conferma» e non contano finché il capocantiere non le conferma o le
 * corregge, cioè le scrive a sua volta. Le ore già confermate le toglie solo chi approva.
 */
@Service
public class OraMacchinaService {

    private static final long GIORNI_MASSIMI = 366;

    /** Confermare o correggere le ore dei mezzi scritte dal caposquadra (voce 1.16g). */
    static final String APPROVA = "equipment-hours:approve";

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

    /**
     * Upsert idempotente, compatibile con il reinvio dalla outbox. La riga del mezzo resta bloccata fino alla fine:
     * due invii simultanei per lo stesso mezzo e giorno si mettono in fila e vale l'ultimo.
     */
    @Transactional
    public OraMacchinaDto upsert(UUID id, OraMacchinaDto.Input input, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        controllaCantiere(tenantId, input.siteId(), utente, HttpStatus.UNPROCESSABLE_ENTITY);
        Attrezzatura mezzo = attrezzature.bloccaPerCarico(input.equipmentId(), tenantId)
                .filter(a -> !a.isDeleted() && a.isDetailed())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Le ore si segnano solo per i mezzi con scheda"));
        Instant at = clock.instant();
        Optional<OraMacchina> perId = repository.findByIdAndTenantId(id, tenantId);
        if (perId.isPresent() && perId.get().isDeleted()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Queste ore sono già state cancellate");
        }
        if (perId.isPresent() && (!perId.get().getEquipmentId().equals(input.equipmentId())
                || !perId.get().getWorkDate().equals(input.workDate()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Mezzo e giorno non si cambiano: cancella le ore e segnale di nuovo");
        }
        Optional<OraMacchina> esistente = perId.isPresent() ? perId
                : repository.findFirstByTenantIdAndEquipmentIdAndWorkDateAndDeletedAtIsNull(tenantId,
                        input.equipmentId(), input.workDate());
        if (esistente.isPresent() && !esistente.get().getSiteId().equals(input.siteId())) {
            // Un mezzo lavora su un cantiere al giorno: le ore di un altro cantiere non si spostano da qui.
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Questo mezzo ha già ore su un altro cantiere in quel giorno");
        }
        // Le ore già segnate si correggono anche se il mezzo nel frattempo ha cambiato cantiere; quelle nuove solo
        // se il mezzo sta su questo cantiere e non è stato venduto o restituito prima di quel giorno.
        if (esistente.isEmpty() && !segnabile(tenantId, mezzo, input.siteId(), input.workDate())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Le ore si segnano solo per i mezzi con scheda che stanno su questo cantiere");
        }
        OraMacchina riga = esistente.orElseGet(
                () -> new OraMacchina(id, tenantId, input.equipmentId(), input.workDate(), utente, at));
        riga.segna(input.siteId(), input.hours(), input.source() == null ? "register" : input.source(),
                input.notes(), autorita.contains(APPROVA), utente, at);
        return OraMacchinaDto.from(repository.saveAndFlush(riga));
    }

    /**
     * Cancellazione logica, idempotente, sui cantieri del proprio ambito. Chi non approva toglie solo una proposta mai
     * confermata: le ore confermate sono già nei costi e le toglie il capocantiere.
     */
    @Transactional
    public void delete(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(o -> !o.isDeleted()).ifPresent(o -> {
            controllaCantiere(tenantId, o.getSiteId(), utente, HttpStatus.NOT_FOUND);
            if (o.isConfermata() && !autorita.contains(APPROVA)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Le ore già confermate le toglie il capocantiere");
            }
            o.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }

    /**
     * Quante righe di ore aspettano la conferma sui cantieri del proprio ambito (voce 1.16g, numero rosso sulla voce
     * «Ore attrezzature»). Solo un numero.
     */
    @Transactional(readOnly = true)
    public long daApprovare(String utente) {
        UUID tenantId = ContestoTenant.require();
        var visibili = ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE);
        return repository.inAttesa(tenantId).stream().filter(c -> visibili.consente(c.getSiteId()))
                .mapToLong(OraMacchinaRepository.PerCantiere::getRighe).sum();
    }

    void controllaCantiere(UUID tenantId, UUID siteId, String utente, HttpStatus errore) {
        if (!attrezzature.esisteCantiere(tenantId, siteId)
                || !ambiti.risorseVisibili(tenantId, utente, AttrezzaturaService.TIPO_CANTIERE).consente(siteId)) {
            throw new ResponseStatusException(errore, "Cantiere non trovato");
        }
    }

    /**
     * Di proprietà: caricato sul cantiere; a noleggio o acquistato: registrato per quel cantiere. In entrambi i casi
     * non dopo la vendita o la restituzione.
     */
    boolean segnabile(UUID tenantId, Attrezzatura mezzo, UUID siteId, LocalDate giorno) {
        LocalDate fine = mezzo.getSoldOn() != null ? mezzo.getSoldOn() : mezzo.getReturnedOn();
        if (fine != null && giorno.isAfter(fine)) {
            return false;
        }
        return mezzo.isProprieta()
                ? assegnazioni.findFirstByTenantIdAndEquipmentIdAndSiteIdAndDeletedAtIsNull(tenantId, mezzo.getId(),
                        siteId).isPresent()
                : siteId.equals(mezzo.getSiteId());
    }
}
