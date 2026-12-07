package it.civilbeefy.api.cantieri;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface BaselineCantiereRepository extends JpaRepository<BaselineCantiere, UUID> {

    Optional<BaselineCantiere> findByIdAndTenantId(UUID id, UUID tenantId);

    List<BaselineCantiere> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByCreatedAtAsc(UUID tenantId, UUID siteId);
}
