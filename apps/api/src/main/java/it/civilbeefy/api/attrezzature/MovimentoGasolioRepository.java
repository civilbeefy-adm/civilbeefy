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

    /** La cisterna compare in un movimento, anche come cisterna di arrivo di un travaso. */
    @Query("""
            select count(m) > 0 from MovimentoGasolio m
            where m.tenantId = :tenantId and (m.tankId = :tankId or m.targetTankId = :tankId) and m.deletedAt is null
            """)
    boolean usata(UUID tenantId, UUID tankId);

    /**
     * Giacenza della cisterna, senza il movimento indicato: carichi e travasi in arrivo meno rifornimenti e travasi in
     * uscita.
     */
    @Query("""
            select coalesce(sum(case when m.kind = 'load' or m.targetTankId = :tankId then m.liters
                                     else -m.liters end), 0)
            from MovimentoGasolio m
            where m.tenantId = :tenantId and (m.tankId = :tankId or m.targetTankId = :tankId)
              and m.deletedAt is null and m.id <> :senza
            """)
    BigDecimal giacenza(UUID tenantId, UUID tankId, UUID senza);
}
