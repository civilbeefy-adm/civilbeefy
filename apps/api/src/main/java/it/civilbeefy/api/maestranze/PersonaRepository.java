package it.civilbeefy.api.maestranze;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/** Soggetto a RLS: il filtro per tenant è difesa in profondità. */
public interface PersonaRepository extends JpaRepository<Persona, UUID> {

    /** Anche se cancellata. */
    Optional<Persona> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Persona> findByTenantIdAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(UUID tenantId);

    /** La persona attiva collegata a un utente (claim {@code sub}). */
    Optional<Persona> findFirstByTenantIdAndUserIdAndActiveTrueAndDeletedAtIsNull(UUID tenantId, String userId);

    /** La squadra di un caposquadra (le persone attive che lo hanno come caposquadra). */
    List<Persona> findByTenantIdAndTeamLeaderIdAndActiveTrueAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(
            UUID tenantId, UUID teamLeaderId);

    List<Persona> findByTenantIdAndKindInAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(UUID tenantId,
                                                                                         java.util.Collection<String> kinds);

    boolean existsByTenantIdAndUserIdAndDeletedAtIsNullAndIdNot(UUID tenantId, String userId, UUID id);

    /** Esiste (anche cancellata) una persona collegata all'utente: una cancellazione voluta non si ripristina. */
    boolean existsByTenantIdAndUserId(UUID tenantId, String userId);

    boolean existsByTenantIdAndIdAndTeamLeaderTrueAndDeletedAtIsNull(UUID tenantId, UUID id);

    /** Il cantiere esiste in questa azienda e non è cancellato (senza dipendere dal modulo cantieri). */
    @Query(value = "select exists (select 1 from sites where id = :siteId and tenant_id = :tenantId "
            + "and deleted_at is null)", nativeQuery = true)
    boolean esisteCantiere(UUID tenantId, UUID siteId);
}
