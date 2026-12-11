package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Dati del contratto della Contabilità (voce 1.17a), nelle colonne {@code overhead_pct}, {@code profit_pct} e
 * {@code payment_days} di {@code sites}. Si scrivono solo queste tre colonne, senza toccare la versione del cantiere:
 * la scheda cantiere non le conosce, quindi non c'è conflitto con le sue modifiche.
 */
@Service
public class DatiContrattoService {

    private final VerificheContabilita verifiche;
    private final JdbcTemplate jdbc;

    public DatiContrattoService(VerificheContabilita verifiche, JdbcTemplate jdbc) {
        this.verifiche = verifiche;
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<DatiContrattoDto> elenco(String utente) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = verifiche.ambito(tenantId, utente);
        return jdbc.query("SELECT id, code, name, status, client, amount, overhead_pct, profit_pct, payment_days FROM sites "
                        + "WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY code",
                (rs, n) -> new DatiContrattoDto(rs.getObject("id", UUID.class), rs.getString("code"),
                        rs.getString("name"), rs.getString("status"), rs.getString("client"),
                        rs.getBigDecimal("amount"), rs.getBigDecimal("overhead_pct"),
                        rs.getBigDecimal("profit_pct"), rs.getObject("payment_days", Integer.class)), tenantId)
                .stream().filter(d -> ambito.consente(d.id())).toList();
    }

    @Transactional
    public DatiContrattoDto salva(UUID siteId, DatiContrattoDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        verifiche.cantiereVisibile(tenantId, siteId, utente);
        return jdbc.queryForObject("UPDATE sites SET overhead_pct = ?, profit_pct = ?, payment_days = ? "
                        + "WHERE id = ? AND tenant_id = ? RETURNING id, code, name, status, client, amount",
                (rs, n) -> new DatiContrattoDto(siteId, rs.getString("code"), rs.getString("name"),
                        rs.getString("status"), rs.getString("client"), rs.getBigDecimal("amount"), input.overheadPct(), input.profitPct(), input.paymentDays()),
                input.overheadPct(), input.profitPct(), input.paymentDays(), siteId, tenantId);
    }
}
