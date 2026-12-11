package it.civilbeefy.api.rapportini;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Esiti dei compiti (voce 1.13c). Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface EsitoCompitoRepository extends JpaRepository<EsitoCompito, UUID> {

    Optional<EsitoCompito> findByIdAndTenantId(UUID id, UUID tenantId);

    Optional<EsitoCompito> findByTenantIdAndTaskIdAndWorkerIdAndDeletedAtIsNull(UUID tenantId, UUID taskId,
                                                                                UUID workerId);

    List<EsitoCompito> findByTenantIdAndTaskIdInAndDeletedAtIsNull(UUID tenantId, Collection<UUID> taskIds);
}
