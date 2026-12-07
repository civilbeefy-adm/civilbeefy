package it.civilbeefy.api.cantieri;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface AttivitaCantiereRepository extends JpaRepository<AttivitaCantiere, UUID> {

    /** Anche se cancellata. */
    Optional<AttivitaCantiere> findByIdAndTenantId(UUID id, UUID tenantId);

    List<AttivitaCantiere> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderBySortOrderAscStartDateAscNameAsc(UUID tenantId, UUID siteId);
}
