package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface AttrezzaturaRepository extends JpaRepository<Attrezzatura, UUID> {

    /** Anche se cancellata. */
    Optional<Attrezzatura> findByIdAndTenantId(UUID id, UUID tenantId);

    /** Con il blocco della riga: serializza i carichi concorrenti della stessa attrezzatura. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Attrezzatura a where a.id = :id and a.tenantId = :tenantId")
    Optional<Attrezzatura> bloccaPerCarico(UUID id, UUID tenantId);

    List<Attrezzatura> findByTenantIdAndDeletedAtIsNullOrderByNameAsc(UUID tenantId);

    /** Il cantiere esiste in questa azienda e non è cancellato (senza dipendere dal modulo cantieri). */
    @Query(value = "select exists (select 1 from sites where id = :siteId and tenant_id = :tenantId "
            + "and deleted_at is null)", nativeQuery = true)
    boolean esisteCantiere(UUID tenantId, UUID siteId);
}
