package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * DDT dei cantieri (voce 1.14a, ADR 0044). Chi ha solo «Carica DDT» (operaio, caposquadra) fotografa, sceglie il
 * cantiere e invia; chi ha «DDT» in modifica (capocantiere, responsabile, Manager, Proprietà) controlla, assegna le
 * voci WBS e conferma. La conferma scrive i movimenti di carico; ogni salvataggio di un DDT confermato li cancella e
 * li ricrea. Ogni operazione verifica che il cantiere sia dell'azienda e nell'ambito dell'utente, e filtra per tenant
 * anche se la RLS già protegge.
 */
@Service
public class DdtService {

    static final String DDT_VIEW = "materiali-ddt:view";
    static final String DDT_EDIT = "materiali-ddt:edit";
    static final String CARICA_VIEW = "materiali-carica-ddt:view";
    static final String CARICA_EDIT = "materiali-carica-ddt:edit";

    /** Tipo di risorsa dei cantieri per l'ambito dei dati (lo governa il modulo cantieri). */
    private static final String TIPO_CANTIERE = "cantiere";
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    private static final int PAGINA_MASSIMA = 200;
    /** Segnaposto per una clausola {@code in} con insieme vuoto (nessun cantiere visibile). */
    private static final UUID NESSUNO = new UUID(0, 0);

    private final DdtRepository repository;
    private final MaterialeRepository materiali;
    private final MovimentoRepository movimenti;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public DdtService(DdtRepository repository, MaterialeRepository materiali, MovimentoRepository movimenti,
                      AmbitiDati ambiti, Clock clock) {
        this.repository = repository;
        this.materiali = materiali;
        this.movimenti = movimenti;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    /** Elenco paginato dei DDT dei cantieri visibili, dal più recente. */
    @Transactional(readOnly = true)
    public PaginaDto<DdtDto> elenco(UUID siteId, String status, LocalDate from, LocalDate to, String q, int page,
                                    int size, String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        boolean tutti = ambito instanceof AmbitoRisorse.Tutte;
        Collection<UUID> siti = tutti ? List.of(NESSUNO) : nonVuoto(((AmbitoRisorse.Insieme) ambito).id());
        String testo = q == null || q.isBlank() ? null : "%" + q.strip().toLowerCase() + "%";
        Instant da = from == null ? null : from.atStartOfDay(FUSO).toInstant();
        Instant a = to == null ? null : to.plusDays(1).atStartOfDay(FUSO).toInstant();
        var pagina = repository.elenco(tenantId, tutti, siti, siteId, status, da, a, testo,
                PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), PAGINA_MASSIMA),
                        Sort.by(Sort.Direction.DESC, "createdAt")));
        Map<String, String> nomi = nomi(tenantId, pagina.getContent());
        return PaginaDto.of(pagina, d -> dto(tenantId, d, nomi));
    }

    /** I DDT caricati dall'utente, con il cantiere su cui è impegnato come proposta. */
    @Transactional(readOnly = true)
    public DdtDto.Miei miei(String utente) {
        UUID tenantId = ContestoTenant.require();
        List<Ddt> lista = repository.findTop100ByTenantIdAndUploadedByAndDeletedAtIsNullOrderByCreatedAtDesc(
                tenantId, utente);
        Map<String, String> nomi = nomi(tenantId, lista);
        UUID cantiere = repository.cantiereDellaPersona(tenantId, utente).map(UUID::fromString).orElse(null);
        return new DdtDto.Miei(cantiere, lista.stream().map(d -> dto(tenantId, d, nomi)).toList());
    }

    /** Un DDT: chi gestisce i DDT del cantiere, o chi l'ha caricato. */
    @Transactional(readOnly = true)
    public DdtDto leggi(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Ddt d = repository.findByIdAndTenantId(id, tenantId).filter(x -> !x.isDeleted())
                .filter(x -> puoVedere(tenantId, x, utente, autorita))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "DDT non trovato"));
        return dto(tenantId, d, nomi(tenantId, List.of(d)));
    }

    /** Voci WBS di un cantiere (attività del Gantt con il codice gerarchico). */
    @Transactional(readOnly = true)
    public List<DdtDto.VoceWbs> wbs(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        verificaCantiere(tenantId, siteId, utente);
        List<DdtRepository.Attivita> tutte = repository.attivita(tenantId, siteId);
        Set<String> presenti = tutte.stream().map(DdtRepository.Attivita::getId).collect(Collectors.toSet());
        Map<String, List<DdtRepository.Attivita>> figli = new LinkedHashMap<>();
        for (DdtRepository.Attivita a : tutte) {
            String padre = a.getParentId() != null && presenti.contains(a.getParentId()) ? a.getParentId() : "";
            figli.computeIfAbsent(padre, k -> new ArrayList<>()).add(a);
        }
        List<DdtDto.VoceWbs> voci = new ArrayList<>();
        visita(figli, "", "", 0, voci);
        return voci;
    }

    private static void visita(Map<String, List<DdtRepository.Attivita>> figli, String padre, String prefisso,
                               int livello, List<DdtDto.VoceWbs> voci) {
        List<DdtRepository.Attivita> sorelle = figli.getOrDefault(padre, List.of());
        for (int i = 0; i < sorelle.size(); i++) {
            DdtRepository.Attivita a = sorelle.get(i);
            String codice = prefisso.isEmpty() ? String.valueOf(i + 1) : prefisso + "." + (i + 1);
            voci.add(new DdtDto.VoceWbs(UUID.fromString(a.getId()), codice, a.getName(), livello));
            visita(figli, a.getId(), codice, livello + 1, voci);
        }
    }

    /**
     * Upsert idempotente (anche dalla outbox). Con {@code status = confirmed} conferma: crea nell'elenco i materiali
     * nuovi e sostituisce i movimenti del DDT. Un reinvio identico di un DDT già confermato non cambia nulla.
     */
    @Transactional
    public DdtDto upsert(UUID id, DdtDto.Input input, Long versioneAttesa, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        verificaCantiere(tenantId, input.siteId(), utente);
        boolean gestore = autorita.contains(DDT_EDIT);
        Optional<Ddt> esistente = repository.findByIdAndTenantId(id, tenantId);
        if (esistente.filter(Ddt::isDeleted).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Il DDT è stato scartato");
        }
        Instant at = clock.instant();
        if (!gestore) {
            return caricamento(tenantId, id, input, esistente, utente, at);
        }
        if (esistente.isPresent()) {
            Ddt d = esistente.get();
            verificaCantiere(tenantId, d.getSiteId(), utente);
            if (d.isConfirmed() && Ddt.CONFERMATO.equals(input.status()) && stessiDati(d, input)) {
                return dto(tenantId, d, nomi(tenantId, List.of(d)));
            }
            if (versioneAttesa != null && versioneAttesa != d.getVersion()) {
                throw new ConflittoVersioneException(dto(tenantId, d, nomi(tenantId, List.of(d))));
            }
            if (d.isConfirmed() && !Ddt.CONFERMATO.equals(input.status())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Un DDT confermato non torna da controllare");
            }
        }
        verificaWbs(tenantId, input);
        boolean conferma = Ddt.CONFERMATO.equals(input.status());
        if (conferma) {
            verificaRighePerConferma(input.righe());
        }
        Ddt d = esistente.orElseGet(() -> new Ddt(id, tenantId, input.siteId(), utente, at));
        List<DdtDto.Riga> righe = conferma ? conMateriali(tenantId, input, utente, at) : input.righe();
        d.scrivi(input, righe, utente, at);
        if (conferma) {
            d.conferma(utente, at);
            repository.saveAndFlush(d);
            sostituisciMovimenti(tenantId, d, utente, at);
        }
        Ddt salvato = repository.saveAndFlush(d);
        return dto(tenantId, salvato, nomi(tenantId, List.of(salvato)));
    }

    /** Chi può solo caricare: cantiere e nota, solo sui DDT suoi ancora da controllare. */
    private DdtDto caricamento(UUID tenantId, UUID id, DdtDto.Input input, Optional<Ddt> esistente, String utente,
                               Instant at) {
        if (!Ddt.DA_CONTROLLARE.equals(input.status())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "La conferma spetta al capocantiere");
        }
        if (esistente.isPresent()) {
            Ddt d = esistente.get();
            if (!utente.equals(d.getUploadedBy())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "DDT non trovato");
            }
            if (d.isConfirmed()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Il DDT è già stato confermato");
            }
        }
        Ddt d = esistente.orElseGet(() -> new Ddt(id, tenantId, input.siteId(), utente, at));
        d.scriviCaricamento(input.siteId(), input.notes(), utente, at);
        Ddt salvato = repository.saveAndFlush(d);
        return dto(tenantId, salvato, nomi(tenantId, List.of(salvato)));
    }

    /** «Tocca di nuovo per scartare»: cancellazione logica del DDT e dei suoi movimenti, ripetibile. */
    @Transactional
    public void cancella(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Ddt d = repository.findByIdAndTenantId(id, tenantId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "DDT non trovato"));
        if (d.isDeleted()) {
            return;
        }
        boolean gestore = autorita.contains(DDT_EDIT) && cantiereVisibile(tenantId, d.getSiteId(), utente);
        boolean suoDaControllare = autorita.contains(CARICA_EDIT) && utente.equals(d.getUploadedBy())
                && !d.isConfirmed();
        if (!gestore && !suoDaControllare) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "DDT non trovato");
        }
        Instant at = clock.instant();
        movimenti.findByTenantIdAndDeliveryNoteIdAndDeletedAtIsNull(tenantId, id).forEach(m -> m.cancella(utente, at));
        d.cancella(utente, at);
    }

    /**
     * Controllo di riga per foto e PDF del DDT (allegati {@code delivery_notes}). Un DDT non ancora arrivato al server
     * (scattato offline: la foto può partire prima del DDT) lo può allegare chi può caricare DDT; da quando esiste,
     * valgono le regole di lettura del DDT.
     */
    @Transactional(readOnly = true)
    public boolean puoAccedere(UUID id, String utente, Set<String> autorita, boolean scrittura) {
        if (utente == null) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        Optional<Ddt> d = repository.findByIdAndTenantId(id, tenantId);
        if (d.isEmpty()) {
            return scrittura && (autorita.contains(CARICA_EDIT) || autorita.contains(DDT_EDIT));
        }
        if (d.get().isDeleted()) {
            return false;
        }
        if (scrittura && d.get().isConfirmed() && !autorita.contains(DDT_EDIT)) {
            return false;
        }
        return puoVedere(tenantId, d.get(), utente, autorita);
    }

    private boolean puoVedere(UUID tenantId, Ddt d, String utente, Set<String> autorita) {
        if (utente.equals(d.getUploadedBy()) && (autorita.contains(CARICA_VIEW) || autorita.contains(CARICA_EDIT))) {
            return true;
        }
        return (autorita.contains(DDT_VIEW) || autorita.contains(DDT_EDIT))
                && cantiereVisibile(tenantId, d.getSiteId(), utente);
    }

    /** Ogni riga da confermare ha descrizione e quantità maggiore di zero. */
    private static void verificaRighePerConferma(List<DdtDto.Riga> righe) {
        if (righe.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Il DDT non ha righe da confermare");
        }
        for (DdtDto.Riga r : righe) {
            if (r.quantity() == null || r.quantity().signum() <= 0) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Manca la quantità della riga «" + r.description() + "»");
            }
        }
    }

    /** Voci WBS del DDT e delle righe: attività del Gantt dello stesso cantiere. */
    private void verificaWbs(UUID tenantId, DdtDto.Input input) {
        Set<UUID> ids = Stream.concat(Stream.of(input.wbsTaskId()), input.righe().stream().map(DdtDto.Riga::wbsTaskId))
                .filter(Objects::nonNull).collect(Collectors.toSet());
        if (!ids.isEmpty() && repository.attivitaDelCantiere(tenantId, input.siteId(), ids) != ids.size()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Voce WBS non valida per questo cantiere");
        }
    }

    /**
     * Righe con il materiale abbinato: una riga senza materiale si abbina a quello con lo stesso nome o crea una scheda
     * nuova (unità della riga, prezzo della bolla se c'è, altrimenti «costo da completare»).
     */
    private List<DdtDto.Riga> conMateriali(UUID tenantId, DdtDto.Input input, String utente, Instant at) {
        Map<String, UUID> creati = new HashMap<>();
        List<DdtDto.Riga> righe = new ArrayList<>();
        for (DdtDto.Riga r : input.righe()) {
            UUID materiale = r.materialId();
            if (materiale != null && materiali.findByIdAndTenantId(materiale, tenantId)
                    .filter(m -> !m.isDeleted()).isEmpty()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Materiale non trovato nella riga «" + r.description() + "»");
            }
            if (materiale == null) {
                String nome = r.description().strip();
                String chiave = nome.toLowerCase();
                materiale = creati.get(chiave);
                if (materiale == null) {
                    materiale = materiali.attivoPerNome(tenantId, nome).map(Materiale::getId).orElse(null);
                }
                if (materiale == null) {
                    Materiale m = new Materiale(UUID.randomUUID(), tenantId, utente, at);
                    m.scrivi(new MaterialeDto.Input(nome.length() > 200 ? nome.substring(0, 200) : nome,
                            r.unit() == null || r.unit().isBlank() ? "pz" : r.unit(), null, r.unitPrice(),
                            input.supplierName(), null, null, true), utente, at);
                    materiali.save(m);
                    materiale = m.getId();
                }
                creati.put(chiave, materiale);
            }
            righe.add(new DdtDto.Riga(r.id(), r.description(), r.quantity(), r.unit(), materiale, r.uncertain(),
                    r.unitPrice(), r.wbsTaskId(), r.splitGroup(), r.originalQuantity()));
        }
        materiali.flush();
        return righe;
    }

    /**
     * Cancella i movimenti del DDT e li ricrea dalle righe (regola di Alex: modificare un DDT sostituisce, non somma).
     * WBS: della riga, altrimenti del DDT, altrimenti l'ultima usata per quel materiale nello stesso cantiere.
     */
    private void sostituisciMovimenti(UUID tenantId, Ddt d, String utente, Instant at) {
        movimenti.findByTenantIdAndDeliveryNoteIdAndDeletedAtIsNull(tenantId, d.getId())
                .forEach(m -> m.cancella(utente, at));
        movimenti.flush();
        LocalDate data = d.getNoteDate() != null ? d.getNoteDate() : LocalDate.ofInstant(at, FUSO);
        for (DdtDto.Riga r : d.getLines()) {
            UUID wbs = r.wbsTaskId() != null ? r.wbsTaskId() : d.getWbsTaskId();
            if (wbs == null) {
                wbs = movimenti.ultimaWbs(tenantId, d.getSiteId(), r.materialId(), d.getId())
                        .map(UUID::fromString).orElse(null);
            }
            movimenti.save(Movimento.carico(tenantId, d, r.materialId(), r.quantity(), r.unitPrice(), wbs, data,
                    utente, at));
        }
        movimenti.flush();
    }

    /** Stessi dati (reinvio dalla outbox): il materiale abbinato dal server alla conferma non conta come differenza. */
    private static boolean stessiDati(Ddt d, DdtDto.Input i) {
        if (!(d.getSiteId().equals(i.siteId()) && Objects.equals(d.getSupplierName(), Materiale.vuotoANull(i.supplierName()))
                && Objects.equals(d.getNumber(), Materiale.vuotoANull(i.number()))
                && Objects.equals(d.getNoteDate(), i.noteDate()) && Objects.equals(d.getWbsTaskId(), i.wbsTaskId())
                && Objects.equals(d.getNotes(), Materiale.vuotoANull(i.notes()))
                && d.getLines().size() == i.righe().size())) {
            return false;
        }
        for (int k = 0; k < d.getLines().size(); k++) {
            DdtDto.Riga a = d.getLines().get(k);
            DdtDto.Riga b = i.righe().get(k);
            if (!(a.id().equals(b.id()) && a.description().equals(b.description()) && uguali(a.quantity(), b.quantity())
                    && Objects.equals(a.unit(), b.unit()) && uguali(a.unitPrice(), b.unitPrice())
                    && Objects.equals(a.wbsTaskId(), b.wbsTaskId())
                    && (b.materialId() == null || b.materialId().equals(a.materialId())))) {
                return false;
            }
        }
        return true;
    }

    private static boolean uguali(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private DdtDto dto(UUID tenantId, Ddt d, Map<String, String> nomi) {
        int doppioni = d.getSupplierName() == null || d.getNumber() == null ? 0
                : repository.doppioni(tenantId, d.getId(), d.getSupplierName(), d.getNumber());
        return new DdtDto(d.getId(), d.getSiteId(), d.getSupplierName(), d.getNumber(), d.getNoteDate(),
                d.getWbsTaskId(), d.getStatus(), d.getLines(), d.getNotes(), d.getAiStatus(), d.getAiError(), d.getUploadedBy(),
                nomi.get(d.getUploadedBy()), d.getCreatedAt(), nomi.get(d.getConfirmedBy()), d.getConfirmedAt(),
                nomi.get(d.getModifiedBy()), d.getModifiedAt(), doppioni, d.getVersion());
    }

    private Map<String, String> nomi(UUID tenantId, List<Ddt> lista) {
        Set<String> ids = new HashSet<>();
        for (Ddt d : lista) {
            Stream.of(d.getUploadedBy(), d.getConfirmedBy(), d.getModifiedBy()).filter(Objects::nonNull).forEach(ids::add);
        }
        if (ids.isEmpty()) {
            return Map.of();
        }
        Map<String, String> nomi = new HashMap<>();
        repository.nomi(tenantId, ids).forEach(n -> {
            if (n.getName() != null) {
                nomi.put(n.getUserId(), n.getName());
            }
        });
        return nomi;
    }

    private void verificaCantiere(UUID tenantId, UUID siteId, String utente) {
        if (!cantiereVisibile(tenantId, siteId, utente)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
        }
    }

    private boolean cantiereVisibile(UUID tenantId, UUID siteId, String utente) {
        return repository.cantiereEsiste(tenantId, siteId)
                && ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId);
    }

    static Collection<UUID> nonVuoto(Set<UUID> ids) {
        return ids.isEmpty() ? List.of(NESSUNO) : ids;
    }
}
