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
     * altrimenti la proposta dell'operaio, voce 1.12e).
     */
    @Query(value = """
            select cast(w.id as text) as workerId, w.first_name as firstName, w.last_name as lastName,
                   w.qualification as qualification, w.kind as kind, w.company_name as companyName,
                   w.team_leader as teamLeader, cast(w.team_leader_id as text) as teamLeaderId,
                   coalesce(h.manager_hours, h.worker_hours) as hours,
                   coalesce(h.cig_hours, h.worker_cig_hours, 0) as cigHours,
                   h.confirmed_at is not null as confirmed,
                   coalesce(h.manager_activity, h.worker_activity) as activity
            from work_hours h join workers w on w.id = h.worker_id and w.tenant_id = h.tenant_id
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

    /** Cognomi dei capisquadra (anche assenti quel giorno), per la dicitura «Squadra Rossi (…)». */
    @Query(value = "select cast(id as text) as id, last_name as lastName from workers where tenant_id = :tenantId "
            + "and id in (:ids)", nativeQuery = true)
    List<Cognome> cognomi(UUID tenantId, Collection<UUID> ids);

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
        boolean getTeamLeader();
        String getTeamLeaderId();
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

    interface Cognome {
        String getId();
        String getLastName();
    }
}
