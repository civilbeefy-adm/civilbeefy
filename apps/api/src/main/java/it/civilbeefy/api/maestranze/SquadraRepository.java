package it.civilbeefy.api.maestranze;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface SquadraRepository extends JpaRepository<Squadra, UUID> {

    /** Anche se cancellata. */
    Optional<Squadra> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Squadra> findByTenantIdAndDeletedAtIsNullOrderByNameAsc(UUID tenantId);

    /** Il cantiere esiste in questa azienda e non è cancellato (senza dipendere dal modulo cantieri). */
    @Query(value = "select exists (select 1 from sites where id = :siteId and tenant_id = :tenantId "
            + "and deleted_at is null)", nativeQuery = true)
    boolean esisteCantiere(UUID tenantId, UUID siteId);
}
