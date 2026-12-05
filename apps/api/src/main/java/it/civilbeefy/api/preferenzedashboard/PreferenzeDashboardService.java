package it.civilbeefy.api.preferenzedashboard;

import java.time.Clock;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Preferenze della Dashboard dell'utente autenticato: ogni operazione è filtrata per tenant e per utente. */
@Service
public class PreferenzeDashboardService {

    private static final TypeReference<Map<String, Object>> MAPPA = new TypeReference<>() {
    };

    private final PreferenzeDashboardRepository repository;
    private final ValidatoreLayout validatore;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public PreferenzeDashboardService(PreferenzeDashboardRepository repository, ValidatoreLayout validatore,
                                      ObjectMapper objectMapper, Clock clock) {
        this.repository = repository;
        this.validatore = validatore;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    /** Le preferenze dell'utente, o vuoto se non ne ha di attive. */
    @Transactional(readOnly = true)
    public Optional<PreferenzeDashboardDto> mine(String userId) {
        return repository.findByTenantIdAndUserIdAndDeletedAtIsNull(ContestoTenant.require(), userId)
                .map(PreferenzeDashboardDto::from);
    }

    /**
     * Upsert idempotente. Se l'id appartiene a un altro utente: 404. Se l'utente ha già una disposizione attiva
     * con un altro id (creata da un altro dispositivo) quella viene cancellata e vince l'ultima scrittura.
     */
    @Transactional
    public PreferenzeDashboardDto upsert(UUID id, PreferenzeDashboardDto.Input input, String userId) {
        validatore.valida(input.layout());
        Map<String, Object> layout = objectMapper.convertValue(input.layout(), MAPPA);
        UUID tenantId = ContestoTenant.require();
        var at = clock.instant();

        Optional<PreferenzeDashboard> existing = repository.findByIdAndTenantId(id, tenantId);
        if (existing.isPresent()) {
            PreferenzeDashboard p = existing.get();
            if (!p.getUserId().equals(userId)) {
                throw new PreferenzeNonTrovateException();
            }
            if (p.isDeleted()) {
                liberaDisposizioneAttiva(tenantId, userId, at);
            }
            p.replace(layout, at);
            repository.flush();
            return PreferenzeDashboardDto.from(p);
        }
        liberaDisposizioneAttiva(tenantId, userId, at);
        PreferenzeDashboard created = repository.saveAndFlush(new PreferenzeDashboard(id, tenantId, userId, layout, at));
        return PreferenzeDashboardDto.from(created);
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste o è di un altro utente (non si rivela). */
    @Transactional
    public void delete(UUID id, String userId) {
        repository.findByIdAndTenantId(id, ContestoTenant.require())
                .filter(p -> p.getUserId().equals(userId))
                .ifPresent(p -> p.markDeleted(clock.instant()));
        repository.flush();
    }

    /** Cancella l'eventuale altra disposizione attiva: l'indice univoco parziale va liberato prima di scrivere. */
    private void liberaDisposizioneAttiva(UUID tenantId, String userId, java.time.Instant at) {
        repository.findByTenantIdAndUserIdAndDeletedAtIsNull(tenantId, userId).ifPresent(old -> {
            old.markDeleted(at);
            repository.flush();
        });
    }
}
