package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Numeri automatici della situazione «a tutto il…» (voce 1.17d): A1 dai SAL attivi e dalle liste in economia
 * collegate, A4 dagli accordi bonari, P1 dal calcolo dei costi industriali (che applica già le sue regole contro il
 * doppio conteggio). Nessun numero è contato due volte: le fatture non entrano in A1, una lista in economia conta solo
 * dentro il suo SAL, le riserve aperte sono solo un'informazione (la stima di quanto si recupera va in A4 a mano).
 */
@Service
public class FigureSituazioneService {

    private final VerificheContabilita verifiche;
    private final CostiIndustrialiService costi;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public FigureSituazioneService(VerificheContabilita verifiche, CostiIndustrialiService costi, JdbcTemplate jdbc,
                                   Clock clock) {
        this.verifiche = verifiche;
        this.costi = costi;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public FigureSituazioneDto calcola(UUID siteId, LocalDate asOf, Collection<Integer> anniDiConfine,
                                       String utente) {
        UUID tenantId = ContestoTenant.require();
        verifiche.cantiereVisibile(tenantId, siteId, utente);
        FigureSituazioneDto.Cantiere cantiere = jdbc.queryForObject("SELECT code, name, client, amount, overhead_pct "
                + "FROM sites WHERE id = ? AND tenant_id = ?", (rs, n) -> new FigureSituazioneDto.Cantiere(
                        rs.getString("code"), rs.getString("name"), rs.getString("client"), rs.getBigDecimal("amount"),
                        rs.getBigDecimal("overhead_pct")), siteId, tenantId);

        // A1: SAL fino alla data, con le liste in economia collegate (anche loro fino alla data).
        List<FigureSituazioneDto.SalA1> sal = jdbc.query("""
                SELECT s.id, s.number, s.doc_date, s.amount,
                       coalesce((SELECT sum(l.amount) FROM active_documents l
                                 WHERE l.tenant_id = s.tenant_id AND l.sal_id = s.id AND l.kind = 'economy_list'
                                   AND l.deleted_at IS NULL AND l.doc_date <= ?), 0) AS liste
                FROM active_documents s
                WHERE s.tenant_id = ? AND s.site_id = ? AND s.kind = 'sal' AND s.deleted_at IS NULL
                  AND s.doc_date <= ?
                ORDER BY s.doc_date, s.number
                """, (rs, n) -> {
                    BigDecimal importo = rs.getBigDecimal("amount");
                    BigDecimal liste = rs.getBigDecimal("liste");
                    return new FigureSituazioneDto.SalA1(rs.getObject("id", UUID.class), rs.getString("number"),
                            rs.getObject("doc_date", LocalDate.class), importo, liste, importo.add(liste));
                }, asOf, tenantId, siteId, asOf);

        List<FigureSituazioneDto.Accordo> accordi = jdbc.query("""
                SELECT id, number, doc_date, amount FROM active_documents
                WHERE tenant_id = ? AND site_id = ? AND kind = 'settlement' AND deleted_at IS NULL AND doc_date <= ?
                ORDER BY doc_date, number
                """, (rs, n) -> new FigureSituazioneDto.Accordo(rs.getObject("id", UUID.class),
                        rs.getString("number"), rs.getObject("doc_date", LocalDate.class),
                        rs.getBigDecimal("amount")), tenantId, siteId, asOf);

        BigDecimal riserveAperte = jdbc.queryForObject("""
                SELECT coalesce(sum(r.requested_amount), 0) FROM active_documents r
                WHERE r.tenant_id = ? AND r.site_id = ? AND r.kind = 'reserve' AND r.deleted_at IS NULL
                  AND r.doc_date <= ?
                  AND NOT EXISTS (SELECT 1 FROM active_documents a
                                  WHERE a.tenant_id = r.tenant_id AND a.kind = 'settlement' AND a.deleted_at IS NULL
                                    AND a.doc_date <= ? AND a.settled_reserves @> jsonb_build_array(r.id::text))
                """, BigDecimal.class, tenantId, siteId, asOf, asOf);

        CostiIndustrialiDto p1 = costi.calcola(siteId, null, asOf, utente);
        Map<String, BigDecimal> perCategoria = new LinkedHashMap<>();
        p1.categories().forEach(c -> perCategoria.put(c.category(), c.total()));
        Map<String, BigDecimal> finoAllAnno = new LinkedHashMap<>();
        for (Integer anno : new TreeSet<>(anniDiConfine)) {
            LocalDate fine = LocalDate.of(anno, 12, 31);
            finoAllAnno.put(anno.toString(), fine.isBefore(asOf)
                    ? costi.calcola(siteId, null, fine, utente).total() : p1.total());
        }
        List<String> avvisi = new ArrayList<>(p1.warnings());

        return new FigureSituazioneDto(siteId, asOf, cantiere,
                sal.stream().map(FigureSituazioneDto.SalA1::total).reduce(BigDecimal.ZERO, BigDecimal::add), sal,
                accordi.stream().map(FigureSituazioneDto.Accordo::amount).reduce(BigDecimal.ZERO, BigDecimal::add),
                accordi, riserveAperte, p1.total(), perCategoria, finoAllAnno, avvisi, clock.instant());
    }
}
