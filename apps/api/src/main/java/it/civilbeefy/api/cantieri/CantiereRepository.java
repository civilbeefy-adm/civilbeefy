package it.civilbeefy.api.cantieri;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface CantiereRepository extends JpaRepository<Cantiere, UUID> {

    /** Anche se cancellato. */
    Optional<Cantiere> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Cantiere> findByTenantIdAndDeletedAtIsNullOrderByCodeAsc(UUID tenantId);

    List<Cantiere> findByTenantIdAndIdInAndDeletedAtIsNullOrderByCodeAsc(UUID tenantId, Collection<UUID> id);

    boolean existsByTenantIdAndCodeAndDeletedAtIsNullAndIdNot(UUID tenantId, String code, UUID id);

    @Query("select c.id from Cantiere c where c.tenantId = :tenantId and c.managerId = :utente and c.deletedAt is null")
    List<UUID> idDelResponsabile(UUID tenantId, String utente);
}
