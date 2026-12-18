package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface FatturaManutenzioneRepository extends JpaRepository<FatturaManutenzione, UUID> {

    Optional<FatturaManutenzione> findByIdAndTenantId(UUID id, UUID tenantId);

    List<FatturaManutenzione> findByTenantIdAndDeletedAtIsNullOrderByInvoiceDateDescCreatedAtDesc(UUID tenantId);

    /** Fatture con almeno una riga del mezzo ({@code filtro} = {@code [{"equipmentId": "<id>"}]}). */
    @Query(value = """
            select * from equipment_maintenance_invoices
             where tenant_id = :tenantId and deleted_at is null and lines @> cast(:filtro as jsonb)
             order by invoice_date desc, created_at desc
            """, nativeQuery = true)
    List<FatturaManutenzione> delMezzo(UUID tenantId, String filtro);
}
