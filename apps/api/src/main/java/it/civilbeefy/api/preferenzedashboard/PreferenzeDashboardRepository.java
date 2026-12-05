package it.civilbeefy.api.preferenzedashboard;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface PreferenzeDashboardRepository extends JpaRepository<PreferenzeDashboard, UUID> {

    /** Anche se cancellata. */
    Optional<PreferenzeDashboard> findByIdAndTenantId(UUID id, UUID tenantId);

    Optional<PreferenzeDashboard> findByTenantIdAndUserIdAndDeletedAtIsNull(UUID tenantId, String userId);
}
