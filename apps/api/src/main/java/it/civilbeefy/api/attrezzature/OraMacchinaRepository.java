package it.civilbeefy.api.attrezzature;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface OraMacchinaRepository extends JpaRepository<OraMacchina, UUID> {

    Optional<OraMacchina> findByIdAndTenantId(UUID id, UUID tenantId);

    /** La riga viva del mezzo in quel giorno (al massimo una: indice unico parziale). */
    Optional<OraMacchina> findFirstByTenantIdAndEquipmentIdAndWorkDateAndDeletedAtIsNull(UUID tenantId,
                                                                                       UUID equipmentId,
                                                                                       LocalDate workDate);

    List<OraMacchina> findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, UUID siteId, LocalDate dal, LocalDate al);

    /** Righe in attesa di conferma per cantiere (voce 1.16g): l'ambito dei cantieri lo applica il servizio. */
    @Query("select o.siteId as siteId, count(o) as righe from OraMacchina o where o.tenantId = :tenantId "
            + "and o.deletedAt is null and (o.approvedHours is null or o.approvedHours <> o.hours) group by o.siteId")
    List<PerCantiere> inAttesa(UUID tenantId);

    interface PerCantiere {
        UUID getSiteId();
        long getRighe();
    }
}
