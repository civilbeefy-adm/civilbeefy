package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.sql.Date;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Situazione del cantiere «a tutto il…» (voce 1.17d, ADR 0050), sui cantieri nell'ambito dell'utente.
 *
 * <p>Lucchetto (regola 8): confermare e sbloccare richiedono {@code accounting:approve}. Alla conferma il server
 * calcola i numeri automatici fino alla data e li salva nella fotografia ({@code snapshot}); da confermata risponde 409
 * a ogni modifica dei dati e alla cancellazione finché non la si sblocca, e il reinvio identico risponde 200.
 */
@Service
public class SituazioneService {

    /** Chi scrive: id ({@code sub}) e nome dal token, per il registro. */
    public record Autore(String id, String nome) {
    }

    private final SituazioneRepository repository;
    private final VerificheContabilita verifiche;
    private final FigureSituazioneService figure;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final Clock clock;

    public SituazioneService(SituazioneRepository repository, VerificheContabilita verifiche,
                             FigureSituazioneService figure, JdbcTemplate jdbc, ObjectMapper json, Clock clock) {
        this.repository = repository;
        this.verifiche = verifiche;
        this.figure = figure;
        this.jdbc = jdbc;
        this.json = json;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<SituazioneDto> elenco(UUID siteId, String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = verifiche.ambito(tenantId, utente);
        List<Situazione> s = (siteId == null
                ? repository.findByTenantIdAndDeletedAtIsNullOrderByAsOfDesc(tenantId)
                : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByAsOfDesc(tenantId, siteId))
                .stream().filter(x -> ambito.consente(x.getSiteId())).toList();
        return dto(tenantId, s);
    }

    @Transactional
    public SituazioneDto upsert(UUID id, SituazioneDto.Input input, Long versioneAttesa, Autore autore,
                                Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean conferma = Situazione.CONFERMATA.equals(input.status());
        Situazione s = repository.blocca(id, tenantId).orElse(null);
        boolean nuova = s == null || s.isDeleted();
        if (!nuova) {
            verifiche.recordVisibile(tenantId, s.getSiteId(), autore.id());
            SituazioneDto attuale = dto(tenantId, List.of(s)).get(0);
            boolean stessi = stessiDati(attuale, input);
            if (stessi && s.getStatus().equals(input.status())) {
                return attuale;
            }
            if (versioneAttesa != null && versioneAttesa != s.getVersion()) {
                throw new ConflittoVersioneException(attuale);
            }
            if (s.isConfirmed() && conferma && !stessi) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "La situazione è confermata: va sbloccata prima di modificarla");
            }
            if (!s.getSiteId().equals(input.siteId())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Il cantiere di una situazione non si cambia");
            }
        }
        verifiche.cantiereVisibile(tenantId, input.siteId(), autore.id());
        boolean eraConfermata = !nuova && s.isConfirmed();
        if (eraConfermata != conferma && !autorita.contains(VerificheContabilita.APPROVE)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Confermare e sbloccare la situazione spetta a Manager, Proprietà e Amministrazione");
        }
        Instant at = clock.instant();
        if (s == null) {
            s = new Situazione(id, tenantId, autore.id(), at);
        }
        if (nuova) {
            s.registra("created", autore.id(), autore.nome(), at);
        }
        if (eraConfermata && !conferma) {
            s.sblocca(autore.id(), autore.nome(), at);
        }
        boolean scrivi = !eraConfermata || !conferma;
        if (scrivi) {
            controllaRighe(tenantId, id, input.rows());
            s.aggiorna(input, autore.id(), at);
        }
        if (!eraConfermata && conferma) {
            FigureSituazioneDto numeri = figure.calcola(input.siteId(), input.asOf(), input.anniDiConfine(),
                    autore.id());
            s.conferma(scriviJson(numeri), autore.id(), autore.nome(), at);
        }
        Situazione salvata = repository.saveAndFlush(s);
        if (scrivi) {
            scriviRighe(tenantId, id, input.rows());
        }
        return dto(tenantId, List.of(salvata)).get(0);
    }

    /** Cancellazione logica, idempotente. Una situazione confermata non si cancella: 409 finché non la si sblocca. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.blocca(id, tenantId).filter(s -> !s.isDeleted()).ifPresent(s -> {
            verifiche.recordVisibile(tenantId, s.getSiteId(), utente);
            if (s.isConfirmed()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "La situazione è confermata: va sbloccata prima di eliminarla");
            }
            s.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }

    /** Gli id delle righe vengono dal client: non devono essere di un'altra situazione né ripetersi. */
    private void controllaRighe(UUID tenantId, UUID statementId, List<SituazioneDto.Riga> righe) {
        Set<UUID> viste = new HashSet<>();
        for (SituazioneDto.Riga r : righe) {
            if (!viste.add(r.id())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "La stessa riga compare due volte");
            }
        }
        if (viste.isEmpty()) {
            return;
        }
        Integer altrove = jdbc.queryForObject("SELECT count(*) FROM site_statement_rows WHERE tenant_id = ? "
                + "AND id = ANY (?) AND statement_id <> ?", Integer.class, tenantId, viste.toArray(UUID[]::new),
                statementId);
        if (altrove != null && altrove > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Una riga appartiene a un'altra situazione");
        }
    }

    private void scriviRighe(UUID tenantId, UUID statementId, List<SituazioneDto.Riga> righe) {
        jdbc.update("DELETE FROM site_statement_rows WHERE tenant_id = ? AND statement_id = ?", tenantId, statementId);
        int i = 0;
        for (SituazioneDto.Riga r : righe) {
            jdbc.update("""
                    INSERT INTO site_statement_rows (id, tenant_id, statement_id, section, description, amount,
                        supplier, invoice_number, invoice_date, cost_type, competence, estimate_state, quantity_a,
                        quantity_b, days, daily_rate, note, position)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, r.id(), tenantId, statementId, r.section(), r.description().strip(), r.amount(),
                    testo(r.supplier()), testo(r.invoiceNumber()),
                    r.invoiceDate() == null ? null : Date.valueOf(r.invoiceDate()), testo(r.costType()),
                    testo(r.competence()), r.estimateState(), r.quantityA(), r.quantityB(), r.days(), r.dailyRate(),
                    testo(r.note()), i++);
        }
    }

    private List<SituazioneDto> dto(UUID tenantId, Collection<Situazione> situazioni) {
        if (situazioni.isEmpty()) {
            return List.of();
        }
        UUID[] ids = situazioni.stream().map(Situazione::getId).toArray(UUID[]::new);
        Map<UUID, List<SituazioneDto.Riga>> righe = new HashMap<>();
        jdbc.query("SELECT * FROM site_statement_rows WHERE tenant_id = ? AND statement_id = ANY (?) "
                + "ORDER BY position", rs -> {
                    righe.computeIfAbsent(rs.getObject("statement_id", UUID.class), k -> new ArrayList<>())
                            .add(new SituazioneDto.Riga(rs.getObject("id", UUID.class), rs.getString("section"),
                                    rs.getString("description"), rs.getBigDecimal("amount"),
                                    rs.getString("supplier"), rs.getString("invoice_number"),
                                    rs.getObject("invoice_date", java.time.LocalDate.class),
                                    rs.getString("cost_type"), rs.getString("competence"),
                                    rs.getString("estimate_state"), rs.getBigDecimal("quantity_a"),
                                    rs.getBigDecimal("quantity_b"), rs.getBigDecimal("days"),
                                    rs.getBigDecimal("daily_rate"), rs.getString("note")));
                }, tenantId, ids);
        return situazioni.stream().map(s -> new SituazioneDto(s.getId(), s.getSiteId(), s.getAsOf(),
                s.getCompanySharePct(), s.getVariations(), s.getAdvance(), s.getOverheadPeriods(), s.getBidProfit(),
                s.getItemIds(), s.getStatus(), s.getConfirmedBy(), s.getConfirmedAt(), leggiJson(s.getSnapshot()),
                righe.getOrDefault(s.getId(), List.of()), s.getLog(), s.getVersion())).toList();
    }

    private String scriviJson(FigureSituazioneDto numeri) {
        try {
            return json.writeValueAsString(numeri);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Fotografia della situazione non serializzabile", e);
        }
    }

    private FigureSituazioneDto leggiJson(String testo) {
        if (testo == null) {
            return null;
        }
        try {
            return json.readValue(testo, FigureSituazioneDto.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Fotografia della situazione illeggibile", e);
        }
    }

    /** Stessi dati (stato escluso), confrontando gli importi per valore. */
    private static boolean stessiDati(SituazioneDto s, SituazioneDto.Input d) {
        return s.siteId().equals(d.siteId()) && s.asOf().equals(d.asOf())
                && pari(s.companySharePct(), d.companySharePct()) && pari(s.variations(), d.variations())
                && pari(s.advance(), d.advance()) && pari(s.bidProfit(), d.bidProfit())
                && periodi(s.overheadPeriods()).equals(periodi(d.overheadPeriods()))
                && s.itemIds().equals(d.itemIds())
                && righe(s.rows()).equals(righe(d.rows()));
    }

    private static boolean pari(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static String n(BigDecimal v) {
        return v == null ? "" : v.stripTrailingZeros().toPlainString();
    }

    private static List<String> periodi(List<SituazioneDto.PeriodoSg> p) {
        return p.stream().map(x -> Objects.toString(testo(x.label()), "") + "|" + x.toYear() + "|" + n(x.pct()))
                .toList();
    }

    private static List<String> righe(List<SituazioneDto.Riga> r) {
        return r.stream().map(x -> String.join("|", x.id().toString(), x.section(), x.description().strip(),
                n(x.amount()), Objects.toString(testo(x.supplier()), ""),
                Objects.toString(testo(x.invoiceNumber()), ""), Objects.toString(x.invoiceDate(), ""),
                Objects.toString(testo(x.costType()), ""), Objects.toString(testo(x.competence()), ""),
                Objects.toString(x.estimateState(), ""), n(x.quantityA()), n(x.quantityB()), n(x.days()),
                n(x.dailyRate()), Objects.toString(testo(x.note()), ""))).toList();
    }

    private static String testo(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }
}
