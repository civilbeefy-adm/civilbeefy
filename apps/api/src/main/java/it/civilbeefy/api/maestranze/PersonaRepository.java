package it.civilbeefy.api.maestranze;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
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

    /** Schede attive senza utente collegato con questa email (senza distinguere maiuscole): voce 1.12f. */
    List<Persona> findByTenantIdAndEmailIgnoreCaseAndUserIdIsNullAndActiveTrueAndDeletedAtIsNull(UUID tenantId,
                                                                                                 String email);

    boolean existsByTenantIdAndIdAndTeamLeaderTrueAndDeletedAtIsNull(UUID tenantId, UUID id);

    /** Il cantiere esiste in questa azienda e non è cancellato (senza dipendere dal modulo cantieri). */
    @Query(value = "select exists (select 1 from sites where id = :siteId and tenant_id = :tenantId "
            + "and deleted_at is null)", nativeQuery = true)
    boolean esisteCantiere(UUID tenantId, UUID siteId);

    /**
     * La squadra di oggi di ogni persona che ne ha una (ADR 0066): il caposquadra ({@code caposquadra_di}, V38), il
     * suo nome e il suo cantiere con il periodo. Il caposquadra è nella propria squadra.
     */
    @Query(value = """
            select cast(w.id as text) as workerId, cast(l.id as text) as leaderId,
                   trim(l.first_name || ' ' || l.last_name) as leaderName, cast(l.site_id as text) as siteId,
                   l.site_from as validFrom, l.site_until as validUntil
            from workers w join workers l on l.tenant_id = w.tenant_id and l.id = caposquadra_di(w.tenant_id, w.id)
            where w.tenant_id = :tenantId and w.deleted_at is null
            """, nativeQuery = true)
    List<Appartenenza> appartenenze(UUID tenantId);

    /** Come {@link #appartenenze} per una sola persona. */
    @Query(value = """
            select cast(w.id as text) as workerId, cast(l.id as text) as leaderId,
                   trim(l.first_name || ' ' || l.last_name) as leaderName, cast(l.site_id as text) as siteId,
                   l.site_from as validFrom, l.site_until as validUntil
            from workers w join workers l on l.tenant_id = w.tenant_id and l.id = caposquadra_di(w.tenant_id, w.id)
            where w.tenant_id = :tenantId and w.id = :workerId and w.deleted_at is null
            """, nativeQuery = true)
    Optional<Appartenenza> appartenenzaDi(UUID tenantId, UUID workerId);

    /** Le persone di un caposquadra prendono il suo cantiere (ADR 0066, punto 3): cambiano versione per i client. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update workers set site_id = :siteId, site_from = :siteFrom, site_until = :siteUntil,
                   version = version + 1, updated_at = now(), updated_by = :utente
            where tenant_id = :tenantId and team_leader_id = :leaderId and deleted_at is null
              and (site_id is distinct from :siteId or site_from is distinct from :siteFrom
                   or site_until is distinct from :siteUntil)
            """, nativeQuery = true)
    int seguonoIlCaposquadra(UUID tenantId, UUID leaderId, UUID siteId, LocalDate siteFrom, LocalDate siteUntil,
                             String utente);

    /** Revoca del caposquadra: le sue persone tornano libere, sul cantiere dove sono (ADR 0066, punto 4). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update workers set team_leader_id = null, version = version + 1, updated_at = now(), updated_by = :utente
            where tenant_id = :tenantId and team_leader_id = :leaderId and deleted_at is null
            """, nativeQuery = true)
    int liberaLaSquadra(UUID tenantId, UUID leaderId, String utente);

    /**
     * Vero se, in un momento del giorno (a Roma), {@code persona} stava nella squadra di {@code capo}, o era lei stessa
     * il caposquadra: lo dice lo storico {@code team_leader_history} (V38).
     */
    @Query(value = """
            select exists (select 1 from team_leader_history h
                           where h.tenant_id = :tenantId and h.worker_id = :persona
                             and ((not h.team_leader and h.leader_id = :capo) or (h.team_leader and h.worker_id = :capo))
                             and h.valid_from < cast(cast(:giorno as date) + 1 as timestamp) at time zone 'Europe/Rome'
                             and (h.valid_until is null
                                  or h.valid_until > cast(cast(:giorno as date) as timestamp) at time zone 'Europe/Rome'))
            """, nativeQuery = true)
    boolean guidavaIl(UUID tenantId, UUID capo, UUID persona, LocalDate giorno);

    interface Appartenenza {
        String getWorkerId();
        String getLeaderId();
        String getLeaderName();
        String getSiteId();
        LocalDate getValidFrom();
        LocalDate getValidUntil();
    }
}
