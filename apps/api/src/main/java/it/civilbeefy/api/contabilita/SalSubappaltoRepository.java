package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface SalSubappaltoRepository extends JpaRepository<SalSubappalto, UUID> {

    /** Anche se cancellato; con il blocco della riga, così conferma e modifica concorrenti si serializzano. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from SalSubappalto s where s.id = :id and s.tenantId = :tenantId")
    Optional<SalSubappalto> blocca(UUID id, UUID tenantId);

    List<SalSubappalto> findByTenantIdAndDeletedAtIsNullOrderBySalDateDescNumberDesc(UUID tenantId);

    List<SalSubappalto> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderBySalDateDescNumberDesc(UUID tenantId,
                                                                                            UUID siteId);
}
