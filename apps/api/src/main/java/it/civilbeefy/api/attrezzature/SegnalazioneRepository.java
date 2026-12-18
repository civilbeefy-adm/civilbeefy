package it.civilbeefy.api.attrezzature;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface SegnalazioneRepository extends JpaRepository<Segnalazione, UUID> {

    Optional<Segnalazione> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Segnalazione> findByTenantIdAndDeletedAtIsNullOrderByCreatedAtDesc(UUID tenantId);

    List<Segnalazione> findByTenantIdAndReportedByAndDeletedAtIsNullOrderByCreatedAtDesc(UUID tenantId,
                                                                                        String reportedBy);

    /** Altri guasti ancora aperti sullo stesso mezzo: finché ce n'è uno, il mezzo resta guasto. */
    @Query("select count(s) > 0 from Segnalazione s where s.tenantId = :tenantId and s.equipmentId = :equipmentId "
            + "and s.id <> :escluso and s.kind = 'fault' and s.status <> 'closed' and s.deletedAt is null")
    boolean altriGuastiAperti(UUID tenantId, UUID equipmentId, UUID escluso);

    /**
     * Segnalazioni nuove, che nessuno ha ancora preso in carico, per cantiere (voce 1.16g, numero rosso sul menu;
     * risposta di Alex del 18/12/2026: «solo quelle nuove»).
     */
    @Query("select s.siteId as siteId, count(s) as righe from Segnalazione s where s.tenantId = :tenantId "
            + "and s.status = 'open' and s.deletedAt is null group by s.siteId")
    List<OraMacchinaRepository.PerCantiere> aperte(UUID tenantId);
}
