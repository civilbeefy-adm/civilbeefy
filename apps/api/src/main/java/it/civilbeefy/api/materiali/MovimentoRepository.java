package it.civilbeefy.api.materiali;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface MovimentoRepository extends JpaRepository<Movimento, UUID> {

    Optional<Movimento> findByIdAndTenantId(UUID id, UUID tenantId);

    /** Materiale usato (voce 1.14c): gli scarichi più recenti, di un cantiere e/o di chi li ha scritti. */
    @Query("select m from Movimento m where m.tenantId = :tenantId and m.kind = 'out' and m.deletedAt is null "
            + "and (:siteId is null or m.siteId = :siteId) and (:autore is null or m.createdBy = :autore) "
            + "order by m.movementDate desc, m.createdAt desc")
    List<Movimento> scarichi(UUID tenantId, UUID siteId, String autore, org.springframework.data.domain.Pageable pagina);

    List<Movimento> findByTenantIdAndDeliveryNoteIdAndDeletedAtIsNull(UUID tenantId, UUID deliveryNoteId);

    /** Ultima voce WBS usata per un materiale in un cantiere, fuori da questo DDT (terza scelta della WBS). */
    @Query(value = """
            select cast(wbs_task_id as text) from material_movements
            where tenant_id = :tenantId and site_id = :siteId and material_id = :materialId and deleted_at is null
              and wbs_task_id is not null and delivery_note_id is distinct from :ddtId
            order by created_at desc limit 1
            """, nativeQuery = true)
    Optional<String> ultimaWbs(UUID tenantId, UUID siteId, UUID materialId, UUID ddtId);
}
