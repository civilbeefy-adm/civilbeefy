package it.civilbeefy.api.attrezzature;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface OraMacchinaRepository extends JpaRepository<OraMacchina, UUID> {

    Optional<OraMacchina> findByIdAndTenantId(UUID id, UUID tenantId);

    /** La riga viva del mezzo in quel giorno (al massimo una: indice unico parziale). */
    Optional<OraMacchina> findFirstByTenantIdAndEquipmentIdAndWorkDateAndDeletedAtIsNull(UUID tenantId,
                                                                                       UUID equipmentId,
                                                                                       LocalDate workDate);

    List<OraMacchina> findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, UUID siteId, LocalDate dal, LocalDate al);
}
