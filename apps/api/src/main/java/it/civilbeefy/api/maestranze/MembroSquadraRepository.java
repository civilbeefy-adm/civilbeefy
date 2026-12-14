package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface MembroSquadraRepository extends JpaRepository<MembroSquadra, UUID> {

    /** Anche se cancellato. */
    Optional<MembroSquadra> findByIdAndTenantId(UUID id, UUID tenantId);

    List<MembroSquadra> findByTenantIdAndDeletedAtIsNullOrderByValidFromAsc(UUID tenantId);

    List<MembroSquadra> findByTenantIdAndSquadIdAndDeletedAtIsNull(UUID tenantId, UUID squadId);

    List<MembroSquadra> findByTenantIdAndWorkerIdAndDeletedAtIsNull(UUID tenantId, UUID workerId);

    /**
     * Chi è in squadra in un giorno, con la squadra, il suo cantiere e il caposquadra (voce 1.12o). Una persona sta
     * in una sola squadra al giorno (ADR 0060), quindi una riga per persona.
     */
    @Query(value = """
            select cast(m.worker_id as text) as workerId, cast(s.id as text) as squadId, s.name as squadName,
                   cast(s.site_id as text) as siteId, cast(s.leader_id as text) as leaderId,
                   m.valid_from as validFrom, m.valid_until as validUntil
            from squadra_membri m join squadre s on s.id = m.squad_id and s.tenant_id = m.tenant_id
            where m.tenant_id = :tenantId and m.deleted_at is null and s.deleted_at is null
              and m.valid_from <= :giorno and (m.valid_until is null or m.valid_until >= :giorno)
            """, nativeQuery = true)
    List<Appartenenza> appartenenze(UUID tenantId, LocalDate giorno);

    /** Come {@link #appartenenze} per una sola persona. */
    @Query(value = """
            select cast(m.worker_id as text) as workerId, cast(s.id as text) as squadId, s.name as squadName,
                   cast(s.site_id as text) as siteId, cast(s.leader_id as text) as leaderId,
                   m.valid_from as validFrom, m.valid_until as validUntil
            from squadra_membri m join squadre s on s.id = m.squad_id and s.tenant_id = m.tenant_id
            where m.tenant_id = :tenantId and m.worker_id = :workerId and m.deleted_at is null
              and s.deleted_at is null and m.valid_from <= :giorno
              and (m.valid_until is null or m.valid_until >= :giorno)
            limit 1
            """, nativeQuery = true)
    Optional<Appartenenza> appartenenzaDi(UUID tenantId, UUID workerId, LocalDate giorno);

    interface Appartenenza {
        String getWorkerId();
        String getSquadId();
        String getSquadName();
        String getSiteId();
        String getLeaderId();
        LocalDate getValidFrom();
        LocalDate getValidUntil();
    }
}
