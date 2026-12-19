package it.civilbeefy.api.attrezzature;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.GiaImpegnatoException;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Parco di proprietà, inventario di cantiere, noleggi e acquisti (voce 1.16a). Il parco è unico per azienda; noleggi
 * e acquisti seguono l'ambito dei cantieri. I costi li vede solo chi ha il parco o i noleggi (non operai e
 * caposquadra, che vedono le attrezzature per segnalarne i guasti).
 */
@Service
public class AttrezzaturaService {

    static final String PARCO_VIEW = "attrezzature-parco:view";
    static final String PARCO_EDIT = "attrezzature-parco:edit";
    static final String NOLEGGI_VIEW = "attrezzature-noleggi:view";
    static final String NOLEGGI_EDIT = "attrezzature-noleggi:edit";
    static final String TIPO_CANTIERE = "cantiere";

    private final AttrezzaturaRepository repository;
    private final AssegnazioneRepository assegnazioni;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public AttrezzaturaService(AttrezzaturaRepository repository, AssegnazioneRepository assegnazioni,
                               AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.assegnazioni = assegnazioni;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    static boolean vedeCosti(Set<String> autorita) {
        return autorita.contains(PARCO_VIEW) || autorita.contains(PARCO_EDIT) || autorita.contains(NOLEGGI_VIEW)
                || autorita.contains(NOLEGGI_EDIT);
    }

    /** Tutto il parco, più noleggi e acquisti dei cantieri visibili; con le quantità caricate sui cantieri. */
    @Transactional(readOnly = true)
    public List<AttrezzaturaDto> elenco(String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        Map<UUID, List<AssegnazioneDto>> perAttrezzatura = assegnazioni.findByTenantIdAndDeletedAtIsNull(tenantId)
                .stream().map(AssegnazioneDto::from).collect(Collectors.groupingBy(AssegnazioneDto::equipmentId));
        boolean costi = vedeCosti(autorita);
        return repository.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId).stream()
                .filter(a -> a.isProprieta() || ambito.consente(a.getSiteId()))
                .map(a -> AttrezzaturaDto.from(a, perAttrezzatura.getOrDefault(a.getId(), List.of()), costi))
                .toList();
    }

    /**
     * Upsert idempotente. Il parco lo scrive solo chi ha {@code attrezzature-parco:edit}; noleggi e acquisti chi ha
     * {@code attrezzature-noleggi:edit}, sui cantieri del suo ambito. La quantità non scende sotto quella già
     * caricata sui cantieri; un'attrezzatura venduta, o che lascia il parco, viene rilasciata da tutti i cantieri.
     */
    @Transactional
    public AttrezzaturaDto upsert(UUID id, AttrezzaturaDto.Input input, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Attrezzatura esistente = repository.bloccaPerCarico(id, tenantId).orElse(null);
        puoScrivere(input.origin(), autorita);
        if (esistente != null && !esistente.isDeleted()) {
            puoScrivere(esistente.getOrigin(), autorita);
        }
        if (!Attrezzatura.PROPRIETA.equals(input.origin())) {
            cantiereVisibile(tenantId, input.siteId(), utente);
            if (esistente != null && !esistente.isProprieta() && esistente.getSiteId() != null
                    && !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(esistente.getSiteId())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Attrezzatura non trovata");
            }
        }
        Instant at = clock.instant();
        List<Assegnazione> caricate = assegnazioni.findByTenantIdAndEquipmentIdAndDeletedAtIsNull(tenantId, id);
        boolean rilasciaTutto = !Attrezzatura.PROPRIETA.equals(input.origin()) || input.soldOn() != null;
        if (rilasciaTutto) {
            caricate.forEach(c -> c.rilascia(utente, at));
        } else {
            int quantitaNuova = input.detailed() ? 1 : input.quantity();
            int sulCantiere = caricate.stream().mapToInt(Assegnazione::getQuantity).sum();
            if (quantitaNuova < sulCantiere) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Sui cantieri ne sono caricate " + sulCantiere + ": rilasciale prima di ridurre la quantità");
            }
        }
        Attrezzatura a = esistente != null ? esistente : new Attrezzatura(id, tenantId, utente, at);
        a.aggiorna(input, vedeCosti(autorita), utente, at);
        Attrezzatura salvata = repository.saveAndFlush(a);
        List<AssegnazioneDto> rimaste = rilasciaTutto ? List.of()
                : caricate.stream().map(AssegnazioneDto::from).toList();
        return AttrezzaturaDto.from(salvata, rimaste, vedeCosti(autorita));
    }

    /** Cancellazione logica, idempotente: rilascia l'attrezzatura dai cantieri. 204 anche se non esiste. */
    @Transactional
    public void delete(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(a -> !a.isDeleted()).ifPresent(a -> {
            puoScrivere(a.getOrigin(), autorita);
            if (!a.isProprieta()) {
                cantiereVisibile(tenantId, a.getSiteId(), utente);
            }
            Instant at = clock.instant();
            assegnazioni.findByTenantIdAndEquipmentIdAndDeletedAtIsNull(tenantId, id)
                    .forEach(c -> c.rilascia(utente, at));
            a.markDeleted(utente, at);
        });
        repository.flush();
    }

    /**
     * Carica su un cantiere (o rilascia, con quantità 0) un'attrezzatura del parco. La riga si unisce per attrezzatura e
     * cantiere: due dispositivi offline con id diversi scrivono la stessa. La quantità non supera quella libera.
     */
    @Transactional
    public AssegnazioneDto carica(UUID id, AssegnazioneDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        Attrezzatura a = repository.bloccaPerCarico(input.equipmentId(), tenantId).filter(x -> !x.isDeleted())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Attrezzatura non trovata"));
        if (!a.isProprieta() || a.getSoldOn() != null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Si caricano sui cantieri solo le attrezzature del parco non vendute");
        }
        cantiereVisibile(tenantId, input.siteId(), utente);
        Instant at = clock.instant();
        Assegnazione riga = assegnazioni.findFirstByTenantIdAndEquipmentIdAndSiteIdAndDeletedAtIsNull(
                tenantId, input.equipmentId(), input.siteId()).orElse(null);
        if (riga == null) {
            riga = assegnazioni.findByIdAndTenantId(id, tenantId).orElse(null);
            if (riga != null && (!riga.getEquipmentId().equals(input.equipmentId())
                    || !riga.getSiteId().equals(input.siteId()))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Identificativo già usato per un altro carico");
            }
        }
        if (input.quantity() == 0) {
            if (riga != null) {
                riga.rilascia(utente, at);
                assegnazioni.flush();
                return AssegnazioneDto.from(riga);
            }
            return new AssegnazioneDto(id, input.equipmentId(), input.siteId(), 0, 0);
        }
        UUID questa = riga == null ? null : riga.getId();
        int altrove = assegnazioni.findByTenantIdAndEquipmentIdAndDeletedAtIsNull(tenantId, a.getId()).stream()
                .filter(c -> !c.getId().equals(questa)).mapToInt(Assegnazione::getQuantity).sum();
        int libere = a.getQuantity() - altrove;
        if (input.quantity() > libere) {
            // Vale il primo arrivato (voce 1.16m): il client tiene il carico «da rivedere» invece di riprovarlo.
            throw new GiaImpegnatoException(libere <= 0
                    ? "«" + a.getName() + "» è già tutta su altri cantieri"
                    : "Di «" + a.getName() + "» ne sono disponibili solo " + libere);
        }
        if (riga == null) {
            riga = new Assegnazione(id, tenantId, a.getId(), input.siteId(), utente, at);
        }
        riga.imposta(input.quantity(), utente, at);
        return AssegnazioneDto.from(assegnazioni.saveAndFlush(riga));
    }

    private static void puoScrivere(String origine, Set<String> autorita) {
        String serve = Attrezzatura.PROPRIETA.equals(origine) ? PARCO_EDIT : NOLEGGI_EDIT;
        if (!autorita.contains(serve)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, Attrezzatura.PROPRIETA.equals(origine)
                    ? "Il parco di proprietà lo modificano solo Manager e Proprietà"
                    : "Non puoi modificare noleggi e acquisti");
        }
    }

    private void cantiereVisibile(UUID tenantId, UUID siteId, String utente) {
        if (siteId == null || !repository.esisteCantiere(tenantId, siteId)
                || !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
    }
}
