package it.civilbeefy.api.maestranze;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface MembroSquadraRepository extends JpaRepository<MembroSquadra, UUID> {

    /** Anche se cancellato. */
    Optional<MembroSquadra> findByIdAndTenantId(UUID id, UUID tenantId);

    List<MembroSquadra> findByTenantIdAndDeletedAtIsNullOrderByValidFromAsc(UUID tenantId);

    List<MembroSquadra> findByTenantIdAndSquadIdAndDeletedAtIsNull(UUID tenantId, UUID squadId);

    List<MembroSquadra> findByTenantIdAndWorkerIdAndDeletedAtIsNull(UUID tenantId, UUID workerId);
}
