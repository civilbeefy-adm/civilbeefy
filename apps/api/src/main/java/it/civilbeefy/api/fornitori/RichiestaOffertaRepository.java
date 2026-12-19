package it.civilbeefy.api.fornitori;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface RichiestaOffertaRepository extends JpaRepository<RichiestaOfferta, UUID> {

    /** Anche se cancellata. */
    Optional<RichiestaOfferta> findByIdAndTenantId(UUID id, UUID tenantId);

    List<RichiestaOfferta> findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(UUID tenantId);

    boolean existsByTenantIdAndCodeAndIdNot(UUID tenantId, String code, UUID id);
}
