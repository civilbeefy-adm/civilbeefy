package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface DocumentoAttivoRepository extends JpaRepository<DocumentoAttivo, UUID> {

    /** Anche se cancellato; con il blocco della riga, così due accordi sulla stessa riserva si serializzano. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from DocumentoAttivo d where d.id = :id and d.tenantId = :tenantId")
    Optional<DocumentoAttivo> blocca(UUID id, UUID tenantId);

    List<DocumentoAttivo> findByTenantIdAndDeletedAtIsNullOrderByDocDateDescNumberDesc(UUID tenantId);

    List<DocumentoAttivo> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByDocDateDescNumberDesc(UUID tenantId,
                                                                                             UUID siteId);
}
