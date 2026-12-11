package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface CostoCantiereRepository extends JpaRepository<CostoCantiere, UUID> {

    /** Anche se cancellato. */
    Optional<CostoCantiere> findByIdAndTenantId(UUID id, UUID tenantId);

    List<CostoCantiere> findByTenantIdAndDeletedAtIsNullOrderByCostDateDesc(UUID tenantId);

    List<CostoCantiere> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByCostDateDesc(UUID tenantId, UUID siteId);
}
