package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Contabilità passiva: SAL dei subappaltatori (voce 1.17b), sui cantieri nell'ambito dell'utente.
 *
 * <p>Lucchetto (regola 8 della scheda, ADR 0049): confermare, sbloccare e segnare o annullare il pagamento richiedono
 * {@code accounting:approve}. Un SAL confermato risponde 409 a ogni modifica dei dati e alla cancellazione finché non
 * lo si sblocca; il reinvio identico dalla outbox risponde 200 senza cambiare nulla.
 *
 * <p>Fornitura e posa (regola 2): i DDT compresi devono essere DDT confermati dello stesso cantiere, e un DDT sta in un
 * solo SAL, così non si conta due volte né nei materiali né in due SAL.
 */
@Service
public class SalSubappaltoService {

    /** Chi scrive: id ({@code sub}) e nome dal token, per il registro del SAL. */
    public record Autore(String id, String nome) {
    }

    private final SalSubappaltoRepository repository;
    private final VerificheContabilita verifiche;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public SalSubappaltoService(SalSubappaltoRepository repository, VerificheContabilita verifiche,
                                JdbcTemplate jdbc, Clock clock) {
        this.repository = repository;
        this.verifiche = verifiche;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<SalSubappaltoDto> elenco(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = verifiche.ambito(tenantId, utente);
        List<SalSubappalto> sal = (siteId == null
                ? repository.findByTenantIdAndDeletedAtIsNullOrderBySalDateDescNumberDesc(tenantId)
                : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderBySalDateDescNumberDesc(tenantId, siteId))
                .stream().filter(s -> ambito.consente(s.getSiteId())).toList();
        return dto(tenantId, sal);
    }

    @Transactional
    public SalSubappaltoDto upsert(UUID id, SalSubappaltoDto.Input input, Long versioneAttesa, Autore autore,
                                   Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean approva = autorita.contains(VerificheContabilita.APPROVE);
        boolean conferma = SalSubappalto.CONFERMATO.equals(input.status());
        SalSubappalto s = repository.blocca(id, tenantId).orElse(null);
        if (s != null && !s.isDeleted()) {
            verifiche.recordVisibile(tenantId, s.getSiteId(), autore.id());
            SalSubappaltoDto attuale = dto(tenantId, List.of(s)).get(0);
            if (stessiDati(attuale, input) && s.getStatus().equals(input.status())
                    && Objects.equals(s.getPaidOn(), input.paidOn())) {
                return attuale;
            }
            if (versioneAttesa != null && versioneAttesa != s.getVersion()) {
                throw new ConflittoVersioneException(attuale);
            }
            if (s.isConfirmed() && conferma && !stessiDati(attuale, input)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Il SAL è confermato: va sbloccato prima di modificarlo");
            }
        }
        verifiche.cantiereVisibile(tenantId, input.siteId(), autore.id());
        Instant at = clock.instant();
        boolean nuovo = s == null || s.isDeleted();
        boolean eraConfermato = !nuovo && s.isConfirmed();
        if (eraConfermato != conferma || (!Objects.equals(nuovo ? null : s.getPaidOn(), input.paidOn()))) {
            if (!approva) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Confermare, sbloccare e segnare i pagamenti spetta a Manager, Proprietà e Amministrazione");
            }
        }
        if (s == null) {
            s = new SalSubappalto(id, tenantId, autore.id(), at);
        }
        if (nuovo) {
            s.registra("created", autore.id(), autore.nome(), at);
        }
        if (eraConfermato && !conferma) {
            s.sblocca(autore.id(), autore.nome(), at);
        }
        if (!eraConfermato || !conferma) {
            controllaFigli(tenantId, id, input);
            s.aggiorna(input, autore.id(), at);
        }
        if (!eraConfermato && conferma) {
            s.conferma(autore.id(), autore.nome(), at);
        }
        if (conferma && !Objects.equals(s.getPaidOn(), input.paidOn())) {
            s.pagato(input.paidOn(), autore.id(), autore.nome(), at);
        }
        SalSubappalto salvato = repository.saveAndFlush(s);
        if (!eraConfermato || !conferma) {
            scriviFigli(tenantId, id, input);
        }
        return dto(tenantId, List.of(salvato)).get(0);
    }

    /** Cancellazione logica, idempotente. Un SAL confermato non si cancella: 409 finché non lo si sblocca. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.blocca(id, tenantId).filter(s -> !s.isDeleted()).ifPresent(s -> {
            verifiche.recordVisibile(tenantId, s.getSiteId(), utente);
            if (s.isConfirmed()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Il SAL è confermato: va sbloccato prima di cancellarlo");
            }
            s.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }

    private void controllaFigli(UUID tenantId, UUID salId, SalSubappaltoDto.Input input) {
        for (SalSubappaltoDto.Ripartizione r : input.splits()) {
            verifiche.voceWbs(tenantId, input.siteId(), r.wbsTaskId());
        }
        Set<UUID> visti = new HashSet<>();
        for (SalSubappaltoDto.VoceFornitura v : input.deliveryNotes()) {
            UUID ddt = v.deliveryNoteId();
            if (ddt == null) {
                continue;
            }
            if (!visti.add(ddt)) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Lo stesso DDT compare due volte");
            }
            Boolean valido = jdbc.queryForObject("SELECT exists (SELECT 1 FROM delivery_notes WHERE id = ? "
                    + "AND tenant_id = ? AND site_id = ? AND status = 'confirmed' AND deleted_at IS NULL)",
                    Boolean.class, ddt, tenantId, input.siteId());
            if (!Boolean.TRUE.equals(valido)) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Nel SAL si comprendono solo DDT confermati dello stesso cantiere");
            }
            List<String> altri = jdbc.queryForList("""
                    SELECT s.company_name || ' n. ' || s.number FROM subcontract_sal_delivery_notes d
                    JOIN subcontract_sals s ON s.id = d.sal_id AND s.tenant_id = d.tenant_id
                    WHERE d.tenant_id = ? AND d.delivery_note_id = ? AND s.id <> ? AND s.deleted_at IS NULL
                    """, String.class, tenantId, ddt, salId);
            if (!altri.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Un DDT è già compreso nel SAL " + altri.get(0));
            }
        }
    }

    private void scriviFigli(UUID tenantId, UUID salId, SalSubappaltoDto.Input input) {
        jdbc.update("DELETE FROM subcontract_sal_splits WHERE tenant_id = ? AND sal_id = ?", tenantId, salId);
        jdbc.update("DELETE FROM subcontract_sal_delivery_notes WHERE tenant_id = ? AND sal_id = ?", tenantId, salId);
        int i = 0;
        for (SalSubappaltoDto.Ripartizione r : input.splits()) {
            jdbc.update("INSERT INTO subcontract_sal_splits (id, tenant_id, sal_id, wbs_task_id, amount, position) "
                    + "VALUES (?, ?, ?, ?, ?, ?)", UUID.randomUUID(), tenantId, salId, r.wbsTaskId(), r.amount(), i++);
        }
        i = 0;
        for (SalSubappaltoDto.VoceFornitura v : input.deliveryNotes()) {
            jdbc.update("INSERT INTO subcontract_sal_delivery_notes (id, tenant_id, sal_id, delivery_note_id, "
                    + "description, amount, position) VALUES (?, ?, ?, ?, ?, ?, ?)", UUID.randomUUID(), tenantId,
                    salId, v.deliveryNoteId(), v.description() == null ? null : v.description().strip(),
                    v.amount(), i++);
        }
    }

    private List<SalSubappaltoDto> dto(UUID tenantId, Collection<SalSubappalto> sal) {
        if (sal.isEmpty()) {
            return List.of();
        }
        UUID[] ids = sal.stream().map(SalSubappalto::getId).toArray(UUID[]::new);
        Map<UUID, List<SalSubappaltoDto.Ripartizione>> splits = new HashMap<>();
        jdbc.query("SELECT sal_id, wbs_task_id, amount FROM subcontract_sal_splits WHERE tenant_id = ? "
                + "AND sal_id = ANY (?) ORDER BY position", rs -> {
                    splits.computeIfAbsent(rs.getObject("sal_id", UUID.class), k -> new ArrayList<>())
                            .add(new SalSubappaltoDto.Ripartizione(rs.getObject("wbs_task_id", UUID.class),
                                    rs.getBigDecimal("amount")));
                }, tenantId, ids);
        Map<UUID, List<SalSubappaltoDto.VoceFornitura>> forniture = new HashMap<>();
        jdbc.query("SELECT sal_id, delivery_note_id, description, amount FROM subcontract_sal_delivery_notes "
                + "WHERE tenant_id = ? AND sal_id = ANY (?) ORDER BY position", rs -> {
                    forniture.computeIfAbsent(rs.getObject("sal_id", UUID.class), k -> new ArrayList<>())
                            .add(new SalSubappaltoDto.VoceFornitura(rs.getObject("delivery_note_id", UUID.class),
                                    rs.getString("description"), rs.getBigDecimal("amount")));
                }, tenantId, ids);
        Map<UUID, Integer> giorni = new HashMap<>();
        jdbc.query("SELECT id, payment_days FROM sites WHERE tenant_id = ? AND payment_days IS NOT NULL",
                rs -> {
                    giorni.put(rs.getObject("id", UUID.class), rs.getInt("payment_days"));
                }, tenantId);
        return sal.stream().map(s -> {
            Integer g = giorni.get(s.getSiteId());
            LocalDate scadenza = g == null ? null : s.getSalDate().plusDays(g);
            return new SalSubappaltoDto(s.getId(), s.getSiteId(), s.getCompanyName(), s.getNumber(), s.getSalDate(),
                    s.getProgressiveAmount(), s.getAmount(), s.getRetention(), s.getDescription(),
                    s.isSupplyAndInstall(), s.getStatus(), s.getConfirmedBy(), s.getConfirmedAt(), s.getPaidOn(),
                    scadenza, splits.getOrDefault(s.getId(), List.of()), forniture.getOrDefault(s.getId(), List.of()),
                    s.getLog(), s.getVersion());
        }).toList();
    }

    /** Stessi dati del SAL (stato e pagamento esclusi), confrontando gli importi per valore. */
    private static boolean stessiDati(SalSubappaltoDto s, SalSubappaltoDto.Input d) {
        return s.siteId().equals(d.siteId()) && s.companyName().equals(d.companyName().strip())
                && s.number() == d.number() && s.salDate().equals(d.salDate())
                && pari(s.progressiveAmount(), d.progressiveAmount()) && pari(s.amount(), d.amount())
                && pari(s.retention(), d.retention() == null ? BigDecimal.ZERO : d.retention())
                && Objects.equals(s.description(), d.description() == null || d.description().isBlank() ? null
                        : d.description().strip())
                && s.supplyAndInstall() == d.supplyAndInstall()
                && righe(s.splits()).equals(righe(d.splits()))
                && forniture(s.deliveryNotes()).equals(forniture(d.deliveryNotes()));
    }

    private static boolean pari(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static List<String> righe(List<SalSubappaltoDto.Ripartizione> r) {
        return r.stream().map(x -> x.wbsTaskId() + "=" + x.amount().stripTrailingZeros().toPlainString()).toList();
    }

    private static List<String> forniture(List<SalSubappaltoDto.VoceFornitura> r) {
        return r.stream().map(x -> x.deliveryNoteId() + "|" + (x.description() == null ? "" : x.description().strip())
                + "|" + (x.amount() == null ? "" : x.amount().stripTrailingZeros().toPlainString())).toList();
    }
}
