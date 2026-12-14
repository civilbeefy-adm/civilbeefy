package it.civilbeefy.api.rapportini;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/**
 * Soggetto a RLS: il filtro per tenant è difesa in profondità. Ore, persone e cantieri si leggono con query proprie,
 * senza dipendere dai moduli maestranze e cantieri (ADR 0023).
 */
public interface RapportinoRepository extends JpaRepository<Rapportino, UUID> {

    /** Anche se cancellato. */
    Optional<Rapportino> findByIdAndTenantId(UUID id, UUID tenantId);

    /** Il rapportino attivo dello stesso cantiere e giorno (chiave naturale). */
    Optional<Rapportino> findByTenantIdAndSiteIdAndReportDateAndDeletedAtIsNull(UUID tenantId, UUID siteId,
                                                                               LocalDate reportDate);

    List<Rapportino> findByTenantIdAndSiteIdAndReportDateBetweenAndDeletedAtIsNullOrderByReportDateAsc(
            UUID tenantId, UUID siteId, LocalDate from, LocalDate to);

    @Query(value = "select cast(id as text) as id, code, name from sites where tenant_id = :tenantId "
            + "and id = :siteId and deleted_at is null", nativeQuery = true)
    Optional<CantiereBreve> cantiere(UUID tenantId, UUID siteId);

    /**
     * Ore del giorno con la persona: solo le righe con ore effettive o cassa integrazione (quella del capocantiere,
     * altrimenti la proposta dell'operaio, voce 1.12e). La squadra è quella in cui la persona della ditta sta quel
     * giorno sul cantiere del rapportino (voce 1.12o): una squadra ha un solo cantiere, quindi chi ha ore su un altro
     * cantiere non ne ha una.
     */
    @Query(value = """
            select cast(w.id as text) as workerId, w.first_name as firstName, w.last_name as lastName,
                   w.qualification as qualification, w.kind as kind, w.company_name as companyName,
                   cast(sq.id as text) as squadId, sq.name as squadName, cast(sq.leader_id as text) as squadLeaderId,
                   coalesce(h.manager_hours, h.worker_hours) as hours,
                   coalesce(h.cig_hours, h.worker_cig_hours, 0) as cigHours,
                   h.confirmed_at is not null as confirmed,
                   coalesce(h.manager_activity, h.worker_activity) as activity
            from work_hours h join workers w on w.id = h.worker_id and w.tenant_id = h.tenant_id
            left join lateral (select s.id, s.name, s.leader_id
                               from squadra_membri m join squadre s on s.id = m.squad_id and s.tenant_id = m.tenant_id
                               where m.tenant_id = h.tenant_id and m.worker_id = h.worker_id
                                 and m.deleted_at is null and s.deleted_at is null and s.site_id = h.site_id
                                 and m.valid_from <= h.work_date
                                 and (m.valid_until is null or m.valid_until >= h.work_date)
                               limit 1) sq on w.kind = 'company'
            where h.tenant_id = :tenantId and h.site_id = :siteId and h.work_date = :date and h.deleted_at is null
              and (coalesce(h.manager_hours, h.worker_hours, 0) > 0
                   or coalesce(h.cig_hours, h.worker_cig_hours, 0) > 0)
            order by w.last_name, w.first_name
            """, nativeQuery = true)
    List<OraPresente> presenti(UUID tenantId, UUID siteId, LocalDate date);

    /** Persone a più giorni dell'archivio: presenti e ore effettive per giorno (stesso filtro di {@link #presenti}). */
    @Query(value = """
            select h.work_date as date, count(distinct h.worker_id) as people,
                   coalesce(sum(coalesce(h.manager_hours, h.worker_hours, 0)), 0) as hours
            from work_hours h
            where h.tenant_id = :tenantId and h.site_id = :siteId and h.work_date between :from and :to
              and h.deleted_at is null and (coalesce(h.manager_hours, h.worker_hours, 0) > 0
                   or coalesce(h.cig_hours, h.worker_cig_hours, 0) > 0)
            group by h.work_date
            """, nativeQuery = true)
    List<OreGiorno> orePerGiorno(UUID tenantId, UUID siteId, LocalDate from, LocalDate to);

    interface CantiereBreve {
        String getId();
        String getCode();
        String getName();
    }

    interface OraPresente {
        String getWorkerId();
        String getFirstName();
        String getLastName();
        String getQualification();
        String getKind();
        String getCompanyName();
        String getSquadId();
        String getSquadName();
        String getSquadLeaderId();
        BigDecimal getHours();
        BigDecimal getCigHours();
        boolean getConfirmed();
        String getActivity();
    }

    interface OreGiorno {
        LocalDate getDate();
        long getPeople();
        BigDecimal getHours();
    }
}
