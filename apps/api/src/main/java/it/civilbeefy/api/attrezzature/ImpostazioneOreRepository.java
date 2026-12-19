package it.civilbeefy.api.attrezzature;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
interface ImpostazioneOreRepository extends JpaRepository<ImpostazioneOre, UUID> {

    Optional<ImpostazioneOre> findByIdAndTenantIdAndDeletedAtIsNull(UUID id, UUID tenantId);

    Optional<ImpostazioneOre> findByIdAndTenantId(UUID id, UUID tenantId);
}
