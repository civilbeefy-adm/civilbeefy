package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface CisternaRepository extends JpaRepository<Cisterna, UUID> {

    Optional<Cisterna> findByIdAndTenantId(UUID id, UUID tenantId);

    /** Blocca la cisterna fino alla fine della transazione: i movimenti simultanei si mettono in fila. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Cisterna c where c.id = :id and c.tenantId = :tenantId")
    Optional<Cisterna> blocca(UUID id, UUID tenantId);

    List<Cisterna> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByNameAsc(UUID tenantId, UUID siteId);
}
