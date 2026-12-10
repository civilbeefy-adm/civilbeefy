package it.civilbeefy.api.rapportini;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

/** Racconti del rapportino (voce 1.13b). Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface RaccontoRepository extends JpaRepository<Racconto, UUID> {

    Optional<Racconto> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Racconto> findByTenantIdAndReportIdAndDeletedAtIsNullOrderByCreatedAtAsc(UUID tenantId, UUID reportId);

    /** Prenota la trascrizione: solo un racconto registrato, così due conferme dello stesso audio non ne avviano due. */
    @Modifying
    @Query(value = "update daily_report_dictations set status = 'transcribing', error = null, updated_at = now() "
            + "where tenant_id = :tenantId and id = :id and deleted_at is null and status = 'recorded' and has_audio",
            nativeQuery = true)
    int prenota(UUID tenantId, UUID id);

    @Modifying
    @Query(value = "update daily_report_dictations set status = :stato, error = :errore, updated_at = now() "
            + "where tenant_id = :tenantId and id = :id", nativeQuery = true)
    int stato(UUID tenantId, UUID id, String stato, String errore);

    /** L'audio del racconto è arrivato (allegato confermato). */
    @Query(value = "select count(*) > 0 from attachments where tenant_id = :tenantId "
            + "and entity_type = 'daily_report_dictations' and entity_id = :id and deleted_at is null "
            + "and sha256 is not null", nativeQuery = true)
    boolean haAudio(UUID tenantId, UUID id);
}
