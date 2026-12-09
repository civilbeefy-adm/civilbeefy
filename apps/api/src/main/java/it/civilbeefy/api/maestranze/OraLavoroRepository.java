package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface OraLavoroRepository extends JpaRepository<OraLavoro, UUID> {

    /** Anche se cancellata. */
    Optional<OraLavoro> findByIdAndTenantId(UUID id, UUID tenantId);

    /** La riga attiva della stessa persona, cantiere e giorno (chiave naturale). */
    Optional<OraLavoro> findByTenantIdAndSiteIdAndWorkerIdAndWorkDateAndDeletedAtIsNull(UUID tenantId, UUID siteId,
                                                                                        UUID workerId, LocalDate workDate);

    List<OraLavoro> findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, UUID siteId, LocalDate from, LocalDate to);

    List<OraLavoro> findByTenantIdAndWorkerIdInAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, Collection<UUID> workerIds, LocalDate from, LocalDate to);

    /** Codice e nome dei cantieri indicati (senza dipendere dal modulo cantieri). */
    @Query(value = "select cast(id as text) as id, code, name from sites where tenant_id = :tenantId "
            + "and id in (:ids)", nativeQuery = true)
    List<CantiereBreve> cantieri(UUID tenantId, Collection<UUID> ids);

    interface CantiereBreve {
        String getId();
        String getCode();
        String getName();
    }
}
