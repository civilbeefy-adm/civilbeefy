package it.civilbeefy.api.rapportini;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

/**
 * Compiti della lista da fare (voce 1.13c). Soggetto a RLS: il filtro per tenant è difesa in profondità. Persone e
 * attrezzature si leggono con query proprie, senza dipendere dai moduli maestranze e attrezzature (ADR 0023).
 */
public interface CompitoRepository extends JpaRepository<Compito, UUID> {

    /** Anche se cancellato. */
    Optional<Compito> findByIdAndTenantId(UUID id, UUID tenantId);

    /** I compiti del giorno e quelli ancora aperti dei giorni prima (da {@code from}), per la lista del cantiere. */
    @Query("select c from Compito c where c.tenantId = :tenantId and c.siteId = :siteId and c.deletedAt is null "
            + "and (c.dueDate = :date or (c.dueDate < :date and c.dueDate >= :from and c.status = 'open')) "
            + "order by c.dueDate, c.createdAt")
    List<Compito> lista(UUID tenantId, UUID siteId, LocalDate date, LocalDate from);

    /**
     * I compiti assegnati a una persona o alla sua squadra ({@code persona} e {@code squadra} sono array JSON con un
     * id), del giorno o ancora aperti dei giorni prima. Solo quelli già girati alle squadre.
     */
    @Query(value = """
            select * from todo_tasks
            where tenant_id = :tenantId and deleted_at is null and stage = 'assigned'
              and (assignee_workers @> cast(:persona as jsonb)
                   or (:squadra is not null and assignee_teams @> cast(:squadra as jsonb)))
              and (due_date = :date or (due_date < :date and due_date >= :from and status = 'open'))
            order by due_date, created_at
            """, nativeQuery = true)
    List<Compito> miei(UUID tenantId, String persona, String squadra, LocalDate date, LocalDate from);

    /** Quante volte ogni compito del Manager è stato girato alle squadre. */
    @Query("select c.forwardedFrom as id, count(c) as forwards from Compito c where c.tenantId = :tenantId "
            + "and c.forwardedFrom in :ids and c.deletedAt is null group by c.forwardedFrom")
    List<Giri> giri(UUID tenantId, Collection<UUID> ids);

    /**
     * La persona collegata all'utente, attiva (come «Le mie ore»), con la squadra in cui sta e il suo
     * caposquadra (ADR 0066).
     */
    @Query(value = """
            select cast(w.id as text) as id, w.team_leader as teamLeader, trim(w.first_name || ' ' || w.last_name) as name,
                   cast(caposquadra_di(w.tenant_id, w.id) as text) as squadId,
                   cast(caposquadra_di(w.tenant_id, w.id) as text) as squadLeaderId
            from workers w
            where w.tenant_id = :tenantId and w.user_id = :userId and w.active and w.deleted_at is null limit 1
            """, nativeQuery = true)
    Optional<Persona> persona(UUID tenantId, String userId);

    /**
     * Squadre dell'azienda, cioè i caposquadra (ADR 0066), anche non più attivi: un compito vecchio mostra ancora il
     * nome. {@code active} è vero se la squadra può ricevere compiti; {@code leaderId} è nullo se non è più caposquadra.
     */
    @Query(value = "select cast(id as text) as id, 'Squadra di ' || trim(first_name || ' ' || last_name) as name, "
            + "cast(site_id as text) as siteId, (team_leader and active) as active, "
            + "case when team_leader then cast(id as text) end as leaderId from workers "
            + "where tenant_id = :tenantId and id in (:ids) and deleted_at is null", nativeQuery = true)
    List<SquadraBreve> squadre(UUID tenantId, Collection<UUID> ids);

    /** Persone dell'azienda (anche non attive: un compito vecchio mostra ancora il nome). */
    @Query(value = "select cast(id as text) as id, last_name as lastName, first_name as firstName, "
            + "team_leader as teamLeader, active from workers where tenant_id = :tenantId and id in (:ids) "
            + "and deleted_at is null", nativeQuery = true)
    List<PersonaBreve> persone(UUID tenantId, Collection<UUID> ids);

    @Query(value = "select cast(id as text) as id, name from equipment where tenant_id = :tenantId and id in (:ids) "
            + "and deleted_at is null", nativeQuery = true)
    List<MezzoBreve> mezzi(UUID tenantId, Collection<UUID> ids);

    interface Giri {
        UUID getId();
        long getForwards();
    }

    interface Persona {
        String getId();
        boolean getTeamLeader();
        String getName();
        /** La squadra in cui sta oggi (nulla se non è in squadra) e il suo caposquadra. */
        String getSquadId();
        String getSquadLeaderId();
    }

    interface SquadraBreve {
        String getId();
        String getName();
        String getSiteId();
        boolean getActive();
        String getLeaderId();
    }

    interface PersonaBreve {
        String getId();
        String getLastName();
        String getFirstName();
        boolean getTeamLeader();
        boolean getActive();
    }

    interface MezzoBreve {
        String getId();
        String getName();
    }
}
