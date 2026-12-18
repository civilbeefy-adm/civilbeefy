package it.civilbeefy.api.cantieri;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface CantiereRepository extends JpaRepository<Cantiere, UUID> {

    /** Anche se cancellato. */
    Optional<Cantiere> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Cantiere> findByTenantIdAndDeletedAtIsNullOrderByCodeAsc(UUID tenantId);

    List<Cantiere> findByTenantIdAndIdInAndDeletedAtIsNullOrderByCodeAsc(UUID tenantId, Collection<UUID> id);

    boolean existsByTenantIdAndCodeAndDeletedAtIsNullAndIdNot(UUID tenantId, String code, UUID id);

    /**
     * Cantieri assegnati all'utente (ambito «assegnati»): quelli di cui è responsabile e quello su cui è impegnata la
     * sua scheda personale (persona attiva e non cancellata, collegata all'utente).
     */
    @Query(nativeQuery = true, value = """
            SELECT s.id FROM sites s
            WHERE s.tenant_id = :tenantId AND s.deleted_at IS NULL
              AND (s.manager_id = :utente OR s.id IN (
                    SELECT w.site_id FROM workers w
                    WHERE w.tenant_id = :tenantId AND w.user_id = :utente AND w.active AND w.deleted_at IS NULL))
            """)
    List<UUID> idAssegnati(UUID tenantId, String utente);

    /** Modifiche (comprese le cancellazioni logiche) dopo il cursore, per {@code GET /api/sync/changes}. */
    @Query("""
            select e from Cantiere e
            where e.tenantId = :tenantId
              and (e.updatedAt > :afterUpdatedAt or (e.updatedAt = :afterUpdatedAt and e.id > :afterId))
            order by e.updatedAt asc, e.id asc
            """)
    List<Cantiere> findChangesSince(@Param("tenantId") UUID tenantId, @Param("afterUpdatedAt") Instant afterUpdatedAt,
            @Param("afterId") UUID afterId, Pageable pageable);
}
