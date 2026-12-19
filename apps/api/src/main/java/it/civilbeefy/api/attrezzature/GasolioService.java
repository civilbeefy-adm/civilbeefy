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
 * prezzo al litro dei carichi lo inserisce solo chi ha {@code fuel:price} (Amministrativo e Manager). Un carico che ha
 * già il prezzo lo correggono o cancellano chi ha {@code fuel:price} o {@code fuel:correct} (Capocantiere): risposta 4
 * di Alex del 15/12/2026. La giacenza resta tra zero e la capacità: un rifornimento non supera il gasolio in cisterna,
 * un carico non la fa traboccare. La cisterna resta bloccata durante il controllo, così due movimenti simultanei non la
 * superano insieme. Quando la cisterna scende sotto il 20% arriva una notifica ai capocantiere del cantiere (risposta 5).
 * Il travaso (voce 1.16i) sposta gasolio tra due cisterne dello stesso cantiere con gli stessi limiti, per tutte e due:
 * le due cisterne si bloccano sempre nello stesso ordine, così due travasi opposti non si aspettano a vicenda.
 */
@Service
public class GasolioService {

    static final String GASOLIO_EDIT = "attrezzature-gasolio:edit";
    static final String PREZZI = "fuel:price";
    static final String CORREGGE = "fuel:correct";
    private static final UUID NESSUNO = new UUID(0, 0);

    private final CisternaRepository cisterne;
    private final MovimentoGasolioRepository movimenti;
    private final AttrezzaturaRepository attrezzature;
    private final OraMacchinaService ore;
    private final AvvisoRiserva riserva;
    private final Clock clock;

    public GasolioService(CisternaRepository cisterne, MovimentoGasolioRepository movimenti,
                          AttrezzaturaRepository attrezzature, OraMacchinaService ore, AvvisoRiserva riserva,
                          Clock clock) {
        this.cisterne = cisterne;
        this.movimenti = movimenti;
        this.attrezzature = attrezzature;
        this.ore = ore;
        this.riserva = riserva;
        this.clock = clock;
    }

    /** Correggere litri e data di un carico con il prezzo, o cancellarlo: chi mette i prezzi e il Capocantiere. */
    static boolean correggeCarichi(Set<String> autorita) {
        return autorita.contains(PREZZI) || autorita.contains(CORREGGE);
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
        BigDecimal capacitaPrima = esistente.map(Cisterna::getCapacityLiters).orElse(null);
        Cisterna c = esistente.orElseGet(() -> new Cisterna(id, tenantId, input.siteId(), utente, at));
        c.aggiorna(input, utente, at);
        if (capacitaPrima != null) {
            // Una capacità più grande abbassa la percentuale: anche così la cisterna può scendere sotto il 20%.
            riserva.seScende(c, giacenza, capacitaPrima, giacenza);
        }
        return CisternaDto.from(cisterne.saveAndFlush(c), giacenza);
    }

    /** Cancellazione logica, idempotente; una cisterna con movimenti non si toglie (i suoi costi resterebbero orfani). */
    @Transactional
    public void cancellaCisterna(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        cisterne.blocca(id, tenantId).filter(c -> !c.isDeleted()).ifPresent(c -> {
            ore.controllaCantiere(tenantId, c.getSiteId(), utente, HttpStatus.NOT_FOUND);
            if (movimenti.usata(tenantId, id)) {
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
        boolean travaso = MovimentoGasolio.TRAVASO.equals(input.kind());
        if (travaso && (input.targetTankId() == null || input.targetTankId().equals(input.tankId()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Scegli la cisterna in cui travasare, diversa da quella di partenza");
        }
        Cisterna[] bloccate = blocca(tenantId, input.tankId(), travaso ? input.targetTankId() : null);
        Cisterna cisterna = bloccate[0];
        Cisterna arrivo = bloccate[1];
        if (cisterna == null || (travaso && arrivo == null)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cisterna non trovata");
        }
        ore.controllaCantiere(tenantId, cisterna.getSiteId(), utente, HttpStatus.UNPROCESSABLE_ENTITY);
        if (travaso && !arrivo.getSiteId().equals(cisterna.getSiteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Il travaso si fa solo tra cisterne dello stesso cantiere");
        }
        Optional<MovimentoGasolio> esistente = movimenti.findByIdAndTenantId(id, tenantId);
        if (esistente.isPresent() && esistente.get().isDeleted()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questo movimento è già stato cancellato");
        }
        if (esistente.isPresent() && (!esistente.get().getTankId().equals(input.tankId())
                || !esistente.get().getKind().equals(input.kind())
                || (travaso && !esistente.get().getTargetTankId().equals(input.targetTankId())))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Cisterne e tipo non si cambiano: cancella il movimento e registralo di nuovo");
        }
        Instant at = clock.instant();
        BigDecimal prima = movimenti.giacenza(tenantId, cisterna.getId(), NESSUNO);
        BigDecimal senza = movimenti.giacenza(tenantId, cisterna.getId(), id);
        if (!registro) {
            // Amministrativo: litri, prezzo e fornitore di un carico già registrato (la data resta).
            MovimentoGasolio m = esistente.filter(e -> prezzi && e.isCarico())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN,
                            "Puoi correggere solo i carichi già registrati"));
            BigDecimal dopo = senza.add(input.liters());
            controllaGiacenza(cisterna, dopo, true);
            m.correggiCarico(input, utente, at);
            riserva.seScende(cisterna, prima, cisterna.getCapacityLiters(), dopo);
            return MovimentoGasolioDto.from(movimenti.saveAndFlush(m), true);
        }
        boolean carico = MovimentoGasolio.CARICO.equals(input.kind());
        if (MovimentoGasolio.RIFORNIMENTO.equals(input.kind())) {
            // Stesso mezzo e stesso giorno: si corregge anche se il mezzo nel frattempo ha lasciato il cantiere.
            boolean giaValido = esistente.filter(e -> e.getEquipmentId().equals(input.equipmentId())
                    && e.getMovementDate().equals(input.movementDate())).isPresent();
            controllaMezzo(tenantId, input, giaValido, cisterna);
        }
        if (!correggeCarichi(autorita) && esistente.filter(e -> e.isCarico() && e.getUnitPrice() != null
                && (e.getLiters().compareTo(input.liters()) != 0
                        || !e.getMovementDate().equals(input.movementDate()))).isPresent()) {
            // Litri e data di un carico con il prezzo fanno il costo del cantiere: li cambia chi può correggerlo.
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Questo carico ha già il prezzo: litri e data "
                    + "li corregge l'Amministrativo, il Manager o il Capocantiere");
        }
        BigDecimal dopo = carico ? senza.add(input.liters()) : senza.subtract(input.liters());
        controllaGiacenza(cisterna, dopo, carico);
        BigDecimal arrivoPrima = null;
        BigDecimal arrivoDopo = null;
        if (travaso) {
            arrivoPrima = movimenti.giacenza(tenantId, arrivo.getId(), NESSUNO);
            arrivoDopo = movimenti.giacenza(tenantId, arrivo.getId(), id).add(input.liters());
            controllaGiacenza(arrivo, arrivoDopo, true);
        }
        MovimentoGasolio m = esistente.orElseGet(
                () -> new MovimentoGasolio(id, tenantId, cisterna, input.kind(), input.targetTankId(), utente, at));
        m.aggiorna(input, prezzi, utente, at);
        riserva.seScende(cisterna, prima, cisterna.getCapacityLiters(), dopo);
        if (travaso) {
            // Meno litri travasati in una correzione possono far scendere sotto il 20% la cisterna di arrivo.
            riserva.seScende(arrivo, arrivoPrima, arrivo.getCapacityLiters(), arrivoDopo);
        }
        return MovimentoGasolioDto.from(movimenti.saveAndFlush(m), vedePrezzi(autorita));
    }

    /**
     * Cancellazione logica, idempotente. Anche togliere un movimento tiene la giacenza tra zero e la capacità (un carico
     * già dato ai mezzi resta, un rifornimento non fa traboccare la cisterna). Chi tiene il registro toglie i movimenti,
     * l'Amministrativo (solo {@code fuel:price}) i carichi; un carico con il prezzo lo toglie solo chi può correggerlo.
     */
    @Transactional
    public void cancellaMovimento(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        movimenti.findByIdAndTenantId(id, tenantId).filter(m -> !m.isDeleted()).ifPresent(m -> {
            ore.controllaCantiere(tenantId, m.getSiteId(), utente, HttpStatus.NOT_FOUND);
            if (!autorita.contains(GASOLIO_EDIT) && !(m.isCarico() && autorita.contains(PREZZI))) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Puoi cancellare solo i carichi");
            }
            if (m.isCarico() && m.getUnitPrice() != null && !correggeCarichi(autorita)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Questo carico ha già il prezzo: lo toglie l'Amministrativo, il Manager o il Capocantiere");
            }
            Cisterna[] bloccate = blocca(tenantId, m.getTankId(), m.getTargetTankId());
            BigDecimal prima = movimenti.giacenza(tenantId, m.getTankId(), NESSUNO);
            BigDecimal dopo = movimenti.giacenza(tenantId, m.getTankId(), id);
            controllaGiacenza(bloccate[0], dopo, m.isCarico());
            BigDecimal arrivoPrima = null;
            BigDecimal arrivoDopo = null;
            if (m.isTravaso()) {
                // Togliere un travaso riporta il gasolio indietro: la cisterna di arrivo deve averlo ancora.
                arrivoPrima = movimenti.giacenza(tenantId, m.getTargetTankId(), NESSUNO);
                arrivoDopo = movimenti.giacenza(tenantId, m.getTargetTankId(), id);
                if (arrivoDopo.signum() < 0) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Il gasolio travasato in "
                            + bloccate[1].getName() + " è già stato usato: correggi prima i suoi movimenti");
                }
            }
            m.markDeleted(utente, clock.instant());
            riserva.seScende(bloccate[0], prima, bloccate[0].getCapacityLiters(), dopo);
            if (m.isTravaso()) {
                riserva.seScende(bloccate[1], arrivoPrima, bloccate[1].getCapacityLiters(), arrivoDopo);
            }
        });
        movimenti.flush();
    }

    /**
     * Blocca la cisterna e, per un travaso, quella di arrivo, sempre nell'ordine degli id (due travasi opposti non si
     * aspettano a vicenda). Restituisce {partenza, arrivo}; una cisterna tolta o di un altro tenant è {@code null}.
     */
    private Cisterna[] blocca(UUID tenantId, UUID partenza, UUID arrivo) {
        Cisterna[] bloccate = new Cisterna[2];
        boolean arrivoPrima = arrivo != null && arrivo.compareTo(partenza) < 0;
        if (arrivoPrima) {
            bloccate[1] = attiva(tenantId, arrivo);
        }
        bloccate[0] = attiva(tenantId, partenza);
        if (arrivo != null && !arrivoPrima) {
            bloccate[1] = attiva(tenantId, arrivo);
        }
        return bloccate;
    }

    private Cisterna attiva(UUID tenantId, UUID id) {
        return cisterne.blocca(id, tenantId).filter(c -> !c.isDeleted()).orElse(null);
    }

    /** La giacenza dopo il movimento resta tra zero e la capacità; il messaggio dice quale limite si supera. */
    private static void controllaGiacenza(Cisterna cisterna, BigDecimal dopo, boolean carico) {
        if (dopo.signum() < 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, carico
                    ? "Questo gasolio è già stato dato ai mezzi: correggi prima i rifornimenti"
                    : "In cisterna non ci sono abbastanza litri");
        }
        if (dopo.compareTo(cisterna.getCapacityLiters()) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "La cisterna " + cisterna.getName() + " conterrebbe "
                    + dopo.toPlainString() + " litri, più della sua capacità");
        }
    }

    /** Il rifornimento va a un mezzo con scheda che sta sul cantiere della cisterna (come le ore delle macchine). */
    private void controllaMezzo(UUID tenantId, MovimentoGasolioDto.Input input, boolean giaValido,
                                Cisterna cisterna) {
        if (input.equipmentId() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Scegli il mezzo da rifornire");
        }
        Attrezzatura mezzo = attrezzature.findByIdAndTenantId(input.equipmentId(), tenantId)
                .filter(a -> !a.isDeleted() && a.isDetailed())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Il gasolio si dà solo ai mezzi con scheda"));
        if (!giaValido && !ore.segnabile(tenantId, mezzo, cisterna.getSiteId(), input.movementDate())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Il mezzo non sta su questo cantiere in quel giorno");
        }
    }
}
