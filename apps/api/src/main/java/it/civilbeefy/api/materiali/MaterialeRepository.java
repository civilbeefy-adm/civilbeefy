package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface MaterialeRepository extends JpaRepository<Materiale, UUID> {

    /** Anche se cancellato. */
    Optional<Materiale> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Materiale> findByTenantIdAndDeletedAtIsNullOrderByNameAsc(UUID tenantId);

    @Query("select m from Materiale m where m.tenantId = :tenantId and m.deletedAt is null "
            + "and lower(m.name) = lower(:name)")
    Optional<Materiale> attivoPerNome(UUID tenantId, String name);

    /** Quantità caricata (carichi meno scarichi) per materiale, nei cantieri indicati o in tutti ({@code tutti}). */
    @Query(value = """
            select cast(material_id as text) as materialId,
                   sum(case when kind = 'in' then quantity else -quantity end) as quantity
            from material_movements
            where tenant_id = :tenantId and deleted_at is null and (:tutti or site_id in (:siti))
            group by material_id
            """, nativeQuery = true)
    List<Quantita> quantita(UUID tenantId, boolean tutti, Collection<UUID> siti);

    interface Quantita {
        String getMaterialId();
        BigDecimal getQuantity();
    }
}
