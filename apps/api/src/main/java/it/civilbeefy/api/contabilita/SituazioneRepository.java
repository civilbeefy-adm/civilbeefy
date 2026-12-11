package it.civilbeefy.api.contabilita;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface SituazioneRepository extends JpaRepository<Situazione, UUID> {

    /** Anche se cancellata; con il blocco della riga, così conferma e modifica concorrenti si serializzano. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from Situazione s where s.id = :id and s.tenantId = :tenantId")
    Optional<Situazione> blocca(UUID id, UUID tenantId);

    List<Situazione> findByTenantIdAndDeletedAtIsNullOrderByAsOfDesc(UUID tenantId);

    List<Situazione> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByAsOfDesc(UUID tenantId, UUID siteId);
}
