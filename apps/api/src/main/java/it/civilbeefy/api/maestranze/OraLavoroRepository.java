package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface OraLavoroRepository extends JpaRepository<OraLavoro, UUID> {

    /** Anche se cancellata. */
    Optional<OraLavoro> findByIdAndTenantId(UUID id, UUID tenantId);

    /** La riga attiva della stessa persona, cantiere e giorno (chiave naturale). */
    Optional<OraLavoro> findByTenantIdAndSiteIdAndWorkerIdAndWorkDateAndDeletedAtIsNull(UUID tenantId, UUID siteId,
                                                                                        UUID workerId, LocalDate workDate);

    List<OraLavoro> findByTenantIdAndSiteIdAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, UUID siteId, LocalDate from, LocalDate to);

    List<OraLavoro> findByTenantIdAndWorkerIdInAndWorkDateBetweenAndDeletedAtIsNullOrderByWorkDateAsc(
            UUID tenantId, Collection<UUID> workerIds, LocalDate from, LocalDate to);

    /**
     * Righe «da verificare» di subappalto e cottimo per cantiere (voce 1.12f): ore inviate dalla persona che il
     * capocantiere non ha ancora né corretto né confermato, con il giorno più vecchio (per aprire la pagina già su quel
     * giorno, voce 4.8). L'ambito dei cantieri lo applica il servizio.
     */
    @Query(value = "select r.site_id as siteId, count(*) as righe, cast(min(r.work_date) as text) as primoGiorno from work_hours r join workers w "
            + "on w.id = r.worker_id and w.tenant_id = r.tenant_id where r.tenant_id = :tenantId "
            + "and r.deleted_at is null and r.worker_sent_at is not null and r.worker_hours is not null "
            + "and r.manager_hours is null and r.confirmed_at is null and w.deleted_at is null "
            + "and w.kind in ('subcontract', 'piecework') group by r.site_id", nativeQuery = true)
    List<DaVerificare> daVerificare(UUID tenantId);

    interface DaVerificare {
        UUID getSiteId();
        long getRighe();
        /** Data ISO (aaaa-mm-gg): come testo, per non dipendere dalla conversione delle date native. */
        String getPrimoGiorno();
    }

    /** Codice e nome dei cantieri indicati (senza dipendere dal modulo cantieri). */
    @Query(value = "select cast(id as text) as id, code, name from sites where tenant_id = :tenantId "
            + "and id in (:ids)", nativeQuery = true)
    List<CantiereBreve> cantieri(UUID tenantId, Collection<UUID> ids);

    interface CantiereBreve {
        String getId();
        String getCode();
        String getName();
    }
}
