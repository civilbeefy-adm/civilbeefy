package it.civilbeefy.api.cantieri;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface CalendarioCantiereRepository extends JpaRepository<CalendarioCantiere, UUID> {

    Optional<CalendarioCantiere> findByIdAndTenantId(UUID id, UUID tenantId);
}
