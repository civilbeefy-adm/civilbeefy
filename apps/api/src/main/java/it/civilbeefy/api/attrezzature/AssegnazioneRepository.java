package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface AssegnazioneRepository extends JpaRepository<Assegnazione, UUID> {

    Optional<Assegnazione> findByIdAndTenantId(UUID id, UUID tenantId);

    Optional<Assegnazione> findFirstByTenantIdAndEquipmentIdAndSiteIdAndDeletedAtIsNull(UUID tenantId,
                                                                                    UUID equipmentId, UUID siteId);

    List<Assegnazione> findByTenantIdAndDeletedAtIsNull(UUID tenantId);

    List<Assegnazione> findByTenantIdAndEquipmentIdAndDeletedAtIsNull(UUID tenantId, UUID equipmentId);
}
