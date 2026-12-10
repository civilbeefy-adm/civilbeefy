package it.civilbeefy.api.materiali;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Materiale usato (voce 1.14c): scarichi dal cantiere, che tolgono dalla giacenza (caricato con i DDT meno usato).
 * Operaio e caposquadra ({@code materiali-usato:edit}) scrivono e vedono i loro; chi gestisce i DDT
 * ({@code materiali-ddt:edit}: capocantiere, manager) vede e corregge quelli dei cantieri del suo ambito. I carichi
 * dei DDT non si toccano da qui.
 */
@Service
public class MaterialeUsatoService {

    static final String USATO_EDIT = "materiali-usato:edit";
    private static final String TIPO_CANTIERE = "cantiere";

    private final MovimentoRepository movimenti;
    private final MaterialeRepository materiali;
    private final DdtRepository ddt;
    private final AmbitiDati ambiti;
    private final Clock clock;

    public MaterialeUsatoService(MovimentoRepository movimenti, MaterialeRepository materiali, DdtRepository ddt,
                                 AmbitiDati ambiti, Clock clock) {
        this.movimenti = movimenti;
        this.materiali = materiali;
        this.ddt = ddt;
        this.ambiti = ambiti;
        this.clock = clock;
    }

    private static boolean gestore(Set<String> autorita) {
        return autorita.contains(DdtService.DDT_EDIT) || autorita.contains(DdtService.DDT_VIEW);
    }

    @Transactional(readOnly = true)
    public List<MovimentoDto> elenco(UUID siteId, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        boolean tutti = gestore(autorita);
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        return movimenti.scarichi(tenantId, siteId, tutti ? null : utente, PageRequest.of(0, 300)).stream()
                .filter(m -> !tutti || ambito.consente(m.getSiteId()))
                .map(MovimentoDto::from).toList();
    }

    /** Upsert idempotente dalla outbox. Il cantiere è visibile, il materiale esiste, la voce WBS è del cantiere. */
    @Transactional
    public MovimentoDto upsert(UUID id, MovimentoDto.Input input, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Movimento m = movimenti.findByIdAndTenantId(id, tenantId).orElse(null);
        if (m != null) {
            puoCorreggere(tenantId, m, utente, autorita);
        }
        verificaCantiere(tenantId, input.siteId(), utente);
        if (materiali.findByIdAndTenantId(input.materialId(), tenantId).filter(x -> !x.isDeleted()).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Materiale non trovato");
        }
        if (input.wbsTaskId() != null
                && ddt.attivitaDelCantiere(tenantId, input.siteId(), List.of(input.wbsTaskId())) == 0) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Voce WBS non trovata nel cantiere");
        }
        Instant at = clock.instant();
        if (m == null) {
            m = Movimento.scarico(id, tenantId, utente, at);
        }
        m.scriviScarico(input, utente, at);
        return MovimentoDto.from(movimenti.saveAndFlush(m));
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste. */
    @Transactional
    public void delete(UUID id, String utente, Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        movimenti.findByIdAndTenantId(id, tenantId).filter(m -> !m.isDeleted()).ifPresent(m -> {
            puoCorreggere(tenantId, m, utente, autorita);
            m.cancella(utente, clock.instant());
        });
        movimenti.flush();
    }

    /** Solo scarichi; chi l'ha scritto, oppure chi gestisce i DDT del cantiere. */
    private void puoCorreggere(UUID tenantId, Movimento m, String utente, Set<String> autorita) {
        if (!Movimento.SCARICO.equals(m.getKind())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "I carichi si cambiano dal DDT");
        }
        boolean autore = utente.equals(m.getCreatedBy()) && autorita.contains(USATO_EDIT);
        boolean correttore = autorita.contains(DdtService.DDT_EDIT)
                && ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(m.getSiteId());
        if (!autore && !correttore) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Movimento non trovato");
        }
    }

    private void verificaCantiere(UUID tenantId, UUID siteId, String utente) {
        if (!ddt.cantiereEsiste(tenantId, siteId)
                || !ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE).consente(siteId)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
    }
}
