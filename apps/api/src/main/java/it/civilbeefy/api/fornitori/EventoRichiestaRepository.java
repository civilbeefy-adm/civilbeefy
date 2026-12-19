package it.civilbeefy.api.fornitori;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface EventoRichiestaRepository extends JpaRepository<EventoRichiesta, UUID> {

    Optional<EventoRichiesta> findByIdAndTenantId(UUID id, UUID tenantId);

    List<EventoRichiesta> findByTenantIdAndDeletedAtIsNullOrderByCreatedAtAsc(UUID tenantId);
}
