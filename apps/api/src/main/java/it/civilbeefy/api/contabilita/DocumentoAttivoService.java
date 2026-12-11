package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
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
 * Contabilità attiva (voce 1.17c, ADR 0050), sui cantieri nell'ambito dell'utente.
 *
 * <ul>
 *   <li>Chi non ha {@code accounting:approve} (il capocantiere) vede e prepara solo SAL e liste in economia: gli altri
 *       tipi per lui non esistono (404) e non può crearli (403). Segnare o annullare un incasso richiede
 *       {@code accounting:approve}.</li>
 *   <li>La lista in economia è collegata a un SAL dello stesso cantiere (regola 9); un SAL con liste collegate non si
 *       cancella (409).</li>
 *   <li>Una riserva sta in un solo accordo bonario (409 se la si mette in un secondo) e non si cancella finché un
 *       accordo la chiude.</li>
 *   <li>Tipo e cantiere di un documento esistente non cambiano (422): così i collegamenti restano coerenti.</li>
 * </ul>
 */
@Service
public class DocumentoAttivoService {

    /** Tipi che vede e prepara chi non ha {@code accounting:approve} (domanda C2). */
    static final Set<String> TIPI_CAPOCANTIERE = Set.of(DocumentoAttivo.SAL, DocumentoAttivo.LISTA);

    private final DocumentoAttivoRepository repository;
    private final VerificheContabilita verifiche;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public DocumentoAttivoService(DocumentoAttivoRepository repository, VerificheContabilita verifiche,
                                  JdbcTemplate jdbc, Clock clock) {
        this.repository = repository;
        this.verifiche = verifiche;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<DocumentoAttivoDto> elenco(UUID siteId, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        AmbitoRisorse ambito = verifiche.ambito(tenantId, utente);
        boolean tutti = autorita.contains(VerificheContabilita.APPROVE);
        return (siteId == null
                ? repository.findByTenantIdAndDeletedAtIsNullOrderByDocDateDescNumberDesc(tenantId)
                : repository.findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByDocDateDescNumberDesc(tenantId, siteId))
                .stream()
                .filter(d -> ambito.consente(d.getSiteId()) && (tutti || TIPI_CAPOCANTIERE.contains(d.getKind())))
                .map(DocumentoAttivoDto::from).toList();
    }

    @Transactional
    public DocumentoAttivoDto upsert(UUID id, DocumentoAttivoDto.Input input, Long versioneAttesa, String utente,
                                     Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean approva = autorita.contains(VerificheContabilita.APPROVE);
        if (!approva && !TIPI_CAPOCANTIERE.contains(input.kind())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Fatture, riserve e accordi bonari li gestiscono Manager, Proprietà e Amministrazione");
        }
        DocumentoAttivo d = repository.blocca(id, tenantId).orElse(null);
        boolean vivo = d != null && !d.isDeleted();
        if (vivo) {
            visibile(tenantId, d, utente, approva);
            if (stessiDati(d, input)) {
                return DocumentoAttivoDto.from(d);
            }
            if (versioneAttesa != null && versioneAttesa != d.getVersion()) {
                throw new ConflittoVersioneException(DocumentoAttivoDto.from(d));
            }
            if (!d.getKind().equals(input.kind()) || !d.getSiteId().equals(input.siteId())) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Tipo e cantiere di un documento non si cambiano: creane uno nuovo");
            }
        }
        verifiche.cantiereVisibile(tenantId, input.siteId(), utente);
        if (!Objects.equals(vivo ? d.getCollectedOn() : null, input.collectedOn()) && !approva) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Segnare gli incassi spetta a Manager, Proprietà e Amministrazione");
        }
        if (DocumentoAttivo.LISTA.equals(input.kind())) {
            controllaSal(tenantId, input);
        }
        BigDecimal richiesto = DocumentoAttivo.ACCORDO.equals(input.kind())
                ? controllaRiserve(tenantId, id, input) : null;
        Instant at = clock.instant();
        if (d == null) {
            d = new DocumentoAttivo(id, tenantId, utente, at);
        }
        d.aggiorna(input, richiesto, utente, at);
        return DocumentoAttivoDto.from(repository.saveAndFlush(d));
    }

    /** Cancellazione logica, idempotente. 409 per un SAL con liste in economia o una riserva chiusa da un accordo. */
    @Transactional
    public void delete(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean approva = autorita.contains(VerificheContabilita.APPROVE);
        repository.blocca(id, tenantId).filter(d -> !d.isDeleted()).ifPresent(d -> {
            visibile(tenantId, d, utente, approva);
            if (DocumentoAttivo.SAL.equals(d.getKind())) {
                Integer liste = jdbc.queryForObject("SELECT count(*) FROM active_documents WHERE tenant_id = ? "
                        + "AND sal_id = ? AND deleted_at IS NULL", Integer.class, tenantId, id);
                if (liste != null && liste > 0) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Il SAL ha liste in economia collegate: toglile prima di eliminarlo");
                }
            }
            if (DocumentoAttivo.RISERVA.equals(d.getKind())) {
                List<String> accordi = accordiCon(tenantId, id, null);
                if (!accordi.isEmpty()) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "La riserva è chiusa dall'accordo bonario n. " + accordi.get(0));
                }
            }
            d.markDeleted(utente, clock.instant());
        });
        repository.flush();
    }

    /** Fuori ambito, o di un tipo che l'utente non vede: 404, come se non esistesse. */
    private void visibile(UUID tenantId, DocumentoAttivo d, String utente, boolean approva) {
        verifiche.recordVisibile(tenantId, d.getSiteId(), utente);
        if (!approva && !TIPI_CAPOCANTIERE.contains(d.getKind())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Non trovato");
        }
    }

    private void controllaSal(UUID tenantId, DocumentoAttivoDto.Input input) {
        Boolean valido = jdbc.queryForObject("SELECT exists (SELECT 1 FROM active_documents WHERE id = ? "
                + "AND tenant_id = ? AND site_id = ? AND kind = 'sal' AND deleted_at IS NULL)", Boolean.class,
                input.salId(), tenantId, input.siteId());
        if (!Boolean.TRUE.equals(valido)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "La lista in economia va collegata a un SAL dello stesso cantiere");
        }
    }

    /** Le riserve chiuse sono riserve dello stesso cantiere, in nessun altro accordo; restituisce quanto chiedevano. */
    private BigDecimal controllaRiserve(UUID tenantId, UUID accordoId, DocumentoAttivoDto.Input input) {
        Set<UUID> viste = new HashSet<>();
        BigDecimal totale = BigDecimal.ZERO;
        for (UUID riserva : input.settledReserves()) {
            if (!viste.add(riserva)) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "La stessa riserva compare due volte");
            }
            List<BigDecimal> richiesto = jdbc.queryForList("SELECT requested_amount FROM active_documents "
                    + "WHERE id = ? AND tenant_id = ? AND site_id = ? AND kind = 'reserve' AND deleted_at IS NULL",
                    BigDecimal.class, riserva, tenantId, input.siteId());
            if (richiesto.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "L'accordo bonario chiude solo riserve dello stesso cantiere");
            }
            List<String> altri = accordiCon(tenantId, riserva, accordoId);
            if (!altri.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Una riserva è già chiusa dall'accordo bonario n. " + altri.get(0));
            }
            totale = totale.add(richiesto.get(0) == null ? BigDecimal.ZERO : richiesto.get(0));
        }
        return totale;
    }

    /** Numeri degli accordi bonari (vivi, diversi da {@code tranne}) che chiudono la riserva. */
    private List<String> accordiCon(UUID tenantId, UUID riserva, UUID tranne) {
        return jdbc.queryForList("SELECT number FROM active_documents WHERE tenant_id = ? AND kind = 'settlement' "
                + "AND deleted_at IS NULL AND settled_reserves @> jsonb_build_array(?::text) AND id <> ?",
                String.class, tenantId, riserva.toString(), tranne == null ? new UUID(0, 0) : tranne);
    }

    private static boolean stessiDati(DocumentoAttivo d, DocumentoAttivoDto.Input i) {
        return d.getSiteId().equals(i.siteId()) && d.getKind().equals(i.kind()) && d.getNumber().equals(i.number().strip())
                && d.getDocDate().equals(i.docDate())
                && pari(d.getAmount(), i.amount() == null ? BigDecimal.ZERO : i.amount())
                && pari(d.getVatRate(), i.vatRate())
                && Objects.equals(d.getDescription(), testo(i.description()))
                && Objects.equals(d.getClient(), testo(i.client()))
                && Objects.equals(d.getSalId(), i.salId()) && Objects.equals(d.getDueDate(), i.dueDate())
                && Objects.equals(d.getCollectedOn(), i.collectedOn())
                && pari(d.getRequestedAmount(), i.requestedAmount())
                && d.getSettledReserves().equals(i.settledReserves());
    }

    private static String testo(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    private static boolean pari(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }
}
