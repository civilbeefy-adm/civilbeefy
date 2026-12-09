package it.civilbeefy.api.rapportini;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface LavorazioneRapportinoRepository extends JpaRepository<LavorazioneRapportino, UUID> {

    /** Anche se cancellata. */
    Optional<LavorazioneRapportino> findByIdAndTenantId(UUID id, UUID tenantId);

    /** La lavorazione attiva dello stesso gruppo nello stesso rapportino (chiave naturale). */
    Optional<LavorazioneRapportino> findByTenantIdAndReportIdAndGroupKindAndGroupKeyAndDeletedAtIsNull(
            UUID tenantId, UUID reportId, String groupKind, String groupKey);

    List<LavorazioneRapportino> findByTenantIdAndReportIdAndDeletedAtIsNull(UUID tenantId, UUID reportId);
}
