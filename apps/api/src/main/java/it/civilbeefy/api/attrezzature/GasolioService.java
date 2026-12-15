package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Registro gasolio (voce 1.16d, decisioni di Alex del 14/12/2026). Le cisterne le aggiunge chi tiene l'inventario del
 * cantiere; carichi e rifornimenti li registrano tutti i ruoli di cantiere ({@code attrezzature-gasolio:edit}); il
 * prezzo al litro dei carichi lo inserisce solo chi ha {@code fuel:price} (Amministrativo e Manager). La giacenza resta
 * tra zero e la capacità: un rifornimento non supera il gasolio in cisterna, un carico non la fa traboccare. La
 * cisterna resta bloccata durante il controllo, così due movimenti simultanei non la superano insieme.
 */
@Service
public class GasolioService {

    static final String GASOLIO_EDIT = "attrezzature-gasolio:edit";
    static final String PREZZI = "fuel:price";
    private static final UUID NESSUNO = new UUID(0, 0);

    private final CisternaRepository cisterne;
    private final MovimentoGasolioRepository movimenti;
    private final AttrezzaturaRepository attrezzature;
    private final OraMacchinaService ore;
    private final Clock clock;

    public GasolioService(CisternaRepository cisterne, MovimentoGasolioRepository movimenti,
                          AttrezzaturaRepository attrezzature, OraMacchinaService ore, Clock clock) {
        this.cisterne = cisterne;
        this.movimenti = movimenti;
        this.attrezzature = attrezzature;
        this.ore = ore;
        this.clock = clock;
    }

    /** Prezzi e fornitori li vede chi vede i costi delle attrezzature (anche il capocantiere) o chi li inserisce. */
    static boolean vedePrezzi(Set<String> autorita) {
        return autorita.contains(PREZZI) || AttrezzaturaService.vedeCosti(autorita);
    }

    @Transactional(readOnly = true)
    public List<CisternaDto> cisterne(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        ore.controllaCantiere(tenantId, siteId, utente, HttpStatus.NOT_FOUND);
        return cisterne.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByNameAsc(tenantId, siteId).stream()
                .map(c -> CisternaDto.from(c, movimenti.giacenza(tenantId, c.getId(), NESSUNO))).toList();
    }

    /** Upsert idempotente. La capacità non scende sotto la giacenza; il cantiere non cambia. */
    @Transactional
    public CisternaDto salvaCisterna(UUID id, CisternaDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        ore.controllaCantiere(tenantId, input.siteId(), utente, HttpStatus.UNPROCESSABLE_ENTITY);
        Optional<Cisterna> esistente = cisterne.blocca(id, tenantId);
        if (esistente.isPresent() && esistente.get().isDeleted()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questa cisterna è già stata tolta");
        }
        if (esistente.isPresent() && !esistente.get().getSiteId().equals(input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "La cisterna non cambia cantiere");
        }
        BigDecimal giacenza = movimenti.giacenza(tenantId, id, NESSUNO);
        if (input.capacityLiters().compareTo(giacenza) < 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "In cisterna ci sono " + giacenza.toPlainString() + " litri: la capacità non può essere minore");
        }
        Instant at = clock.instant();
        Cisterna c = esistente.orElseGet(() -> new Cisterna(id, tenantId, input.siteId(), utente, at));
        c.aggiorna(input, utente, at);
        return CisternaDto.from(cisterne.saveAndFlush(c), giacenza);
    }

    /** Cancellazione logica, idempotente; una cisterna con movimenti non si toglie (i suoi costi resterebbero orfani). */
    @Transactional
    public void cancellaCisterna(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        cisterne.blocca(id, tenantId).filter(c -> !c.isDeleted()).ifPresent(c -> {
            ore.controllaCantiere(tenantId, c.getSiteId(), utente, HttpStatus.NOT_FOUND);
            if (movimenti.existsByTenantIdAndTankIdAndDeletedAtIsNull(tenantId, id)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "La cisterna ha dei movimenti: cancellali prima di toglierla");
            }
            c.markDeleted(utente, clock.instant());
        });
        cisterne.flush();
    }

    /** Tutti i movimenti delle cisterne di un cantiere, dal più vecchio (servono interi per giacenza e consumi). */
    @Transactional(readOnly = true)
    public List<MovimentoGasolioDto> movimenti(UUID siteId, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        ore.controllaCantiere(tenantId, siteId, utente, HttpStatus.NOT_FOUND);
        boolean prezzi = vedePrezzi(autorita);
        return movimenti.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByMovementDateAscCreatedAtAsc(tenantId, siteId)
                .stream().map(m -> MovimentoGasolioDto.from(m, prezzi)).toList();
    }

    /**
     * Upsert idempotente, compatibile con il reinvio dalla outbox. Chi ha solo il permesso dei prezzi (Amministrativo)
     * aggiorna solo prezzo e fornitore di un carico che esiste già.
     */
    @Transactional
    public MovimentoGasolioDto salvaMovimento(UUID id, MovimentoGasolioDto.Input input, String utente,
                                             Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean registro = autorita.contains(GASOLIO_EDIT);
        boolean prezzi = autorita.contains(PREZZI);
        Cisterna cisterna = cisterne.blocca(input.tankId(), tenantId).filter(c -> !c.isDeleted())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Cisterna non trovata"));
        ore.controllaCantiere(tenantId, cisterna.getSiteId(), utente, HttpStatus.UNPROCESSABLE_ENTITY);
        Optional<MovimentoGasolio> esistente = movimenti.findByIdAndTenantId(id, tenantId);
        if (esistente.isPresent() && esistente.get().isDeleted()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questo movimento è già stato cancellato");
        }
        if (esistente.isPresent() && (!esistente.get().getTankId().equals(input.tankId())
                || !esistente.get().getKind().equals(input.kind()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Cisterna e tipo non si cambiano: cancella il movimento e registralo di nuovo");
        }
        Instant at = clock.instant();
        if (!registro) {
            // Solo il prezzo: il movimento deve esistere ed essere un carico.
            MovimentoGasolio m = esistente.filter(MovimentoGasolio::isCarico)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN,
                            "Puoi inserire solo il prezzo dei carichi già registrati"));
            m.prezzo(input, utente, at);
            return MovimentoGasolioDto.from(movimenti.saveAndFlush(m), true);
        }
        boolean carico = MovimentoGasolio.CARICO.equals(input.kind());
        if (!carico) {
            boolean stessoMezzo = esistente.filter(e -> e.getEquipmentId().equals(input.equipmentId())).isPresent();
            controllaMezzo(tenantId, input, stessoMezzo, cisterna);
        }
        BigDecimal giacenza = movimenti.giacenza(tenantId, cisterna.getId(), id);
        if (carico && giacenza.add(input.liters()).compareTo(cisterna.getCapacityLiters()) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La cisterna ne contiene al massimo "
                    + cisterna.getCapacityLiters().subtract(giacenza).toPlainString() + " litri in più");
        }
        if (carico && giacenza.add(input.liters()).signum() < 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Questo gasolio è già stato dato ai mezzi: i litri non possono scendere tanto");
        }
        if (!carico && input.liters().compareTo(giacenza) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "In cisterna ci sono solo " + giacenza.toPlainString() + " litri");
        }
        MovimentoGasolio m = esistente.orElseGet(
                () -> new MovimentoGasolio(id, tenantId, cisterna, input.kind(), utente, at));
        m.aggiorna(input, prezzi, utente, at);
        return MovimentoGasolioDto.from(movimenti.saveAndFlush(m), vedePrezzi(autorita));
    }

    /** Cancellazione logica, idempotente; un carico non si cancella se il gasolio è già stato dato ai mezzi. */
    @Transactional
    public void cancellaMovimento(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        movimenti.findByIdAndTenantId(id, tenantId).filter(m -> !m.isDeleted()).ifPresent(m -> {
            ore.controllaCantiere(tenantId, m.getSiteId(), utente, HttpStatus.NOT_FOUND);
            if (m.isCarico()) {
                cisterne.blocca(m.getTankId(), tenantId);
                if (movimenti.giacenza(tenantId, m.getTankId(), id).signum() < 0) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Questo gasolio è già stato dato ai mezzi: cancella prima i rifornimenti");
                }
            }
            m.markDeleted(utente, clock.instant());
        });
        movimenti.flush();
    }

    /** Il rifornimento va a un mezzo con scheda che sta sul cantiere della cisterna (come le ore delle macchine). */
    private void controllaMezzo(UUID tenantId, MovimentoGasolioDto.Input input, boolean stessoMezzo,
                                Cisterna cisterna) {
        if (input.equipmentId() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Scegli il mezzo da rifornire");
        }
        Attrezzatura mezzo = attrezzature.findByIdAndTenantId(input.equipmentId(), tenantId)
                .filter(a -> !a.isDeleted() && a.isDetailed())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Il gasolio si dà solo ai mezzi con scheda"));
        if (!stessoMezzo && !ore.segnabile(tenantId, mezzo, cisterna.getSiteId(), input.movementDate())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Il mezzo non sta su questo cantiere in quel giorno");
        }
    }
}
