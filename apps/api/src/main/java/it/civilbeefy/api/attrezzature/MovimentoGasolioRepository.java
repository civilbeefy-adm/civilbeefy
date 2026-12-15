package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface MovimentoGasolioRepository extends JpaRepository<MovimentoGasolio, UUID> {

    Optional<MovimentoGasolio> findByIdAndTenantId(UUID id, UUID tenantId);

    List<MovimentoGasolio> findByTenantIdAndSiteIdAndDeletedAtIsNullOrderByMovementDateAscCreatedAtAsc(UUID tenantId,
                                                                                                       UUID siteId);

    boolean existsByTenantIdAndTankIdAndDeletedAtIsNull(UUID tenantId, UUID tankId);

    /** Giacenza della cisterna (carichi meno rifornimenti), senza il movimento indicato. */
    @Query("""
            select coalesce(sum(case when m.kind = 'load' then m.liters else -m.liters end), 0)
            from MovimentoGasolio m
            where m.tenantId = :tenantId and m.tankId = :tankId and m.deletedAt is null and m.id <> :senza
            """)
    BigDecimal giacenza(UUID tenantId, UUID tankId, UUID senza);
}
