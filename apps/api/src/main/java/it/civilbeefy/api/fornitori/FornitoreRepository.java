package it.civilbeefy.api.fornitori;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface FornitoreRepository extends JpaRepository<Fornitore, UUID> {

    /** Anche se cancellata. */
    Optional<Fornitore> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Fornitore> findByTenantIdAndDeletedAtIsNullOrderByNameAsc(UUID tenantId);

    Optional<Fornitore> findFirstByTenantIdAndNameKeyAndDeletedAtIsNull(UUID tenantId, String nameKey);

    Optional<Fornitore> findFirstByTenantIdAndVatNumberAndDeletedAtIsNull(UUID tenantId, String vatNumber);

    /**
     * Nomi delle aziende scritti negli altri moduli, con il modulo ({@code source}) e cosa vi si è preso
     * ({@code usedFor}: il materiale, il mezzo, la qualifica). Gli altri moduli salvano il nome come testo: l'abbinamento
     * per nome normalizzato lo fa il servizio. Tutte tabelle con RLS.
     */
    @Query(value = """
            select distinct 'materials' as source, supplier_name as company, name as usedFor
              from materials where tenant_id = :tenantId and deleted_at is null and supplier_name is not null
            union
            select distinct 'delivery_notes', supplier_name, null
              from delivery_notes where tenant_id = :tenantId and deleted_at is null and supplier_name is not null
            union
            select distinct 'equipment', supplier, name
              from equipment where tenant_id = :tenantId and deleted_at is null and supplier is not null
            union
            select distinct 'fuel', supplier, 'Gasolio'
              from fuel_movements where tenant_id = :tenantId and deleted_at is null and supplier is not null
            union
            select distinct case when kind = 'piecework' then 'piecework' else 'subcontract' end, company_name,
                   qualification
              from workers where tenant_id = :tenantId and deleted_at is null and company_name is not null
                and kind in ('subcontract', 'piecework')
            union
            select distinct 'sals', company_name, null
              from subcontract_sals where tenant_id = :tenantId and deleted_at is null
            """, nativeQuery = true)
    List<NomeAltroModulo> nomiAltriModuli(UUID tenantId);

    interface NomeAltroModulo {
        String getSource();
        String getCompany();
        String getUsedFor();
    }
}
