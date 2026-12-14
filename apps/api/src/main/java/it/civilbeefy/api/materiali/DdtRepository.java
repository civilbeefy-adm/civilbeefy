package it.civilbeefy.api.materiali;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

/**
 * Soggetto a RLS: il filtro per tenant è difesa in profondità. Cantieri, attività del Gantt e rubrica si leggono con
 * query proprie, senza dipendere dai moduli cantieri e utenti (ADR 0023).
 */
public interface DdtRepository extends JpaRepository<Ddt, UUID> {

    /** Anche se cancellato. */
    Optional<Ddt> findByIdAndTenantId(UUID id, UUID tenantId);

    List<Ddt> findTop100ByTenantIdAndUploadedByAndDeletedAtIsNullOrderByCreatedAtDesc(UUID tenantId, String uploadedBy);

    /**
     * Elenco filtrato: cantieri visibili ({@code tutti} o l'insieme {@code siti}), cantiere, stato, periodo di
     * caricamento e testo libero su fornitore e numero.
     */
    @Query("""
            select d from Ddt d where d.tenantId = :tenantId and d.deletedAt is null
              and (:tutti = true or d.siteId in :siti)
              and (:siteId is null or d.siteId = :siteId)
              and (:status is null or d.status = :status)
              and (cast(:from as timestamp) is null or d.createdAt >= :from)
              and (cast(:to as timestamp) is null or d.createdAt < :to)
              and (:q is null or lower(coalesce(d.supplierName, '')) like :q or lower(coalesce(d.number, '')) like :q)
            """)
    Page<Ddt> elenco(UUID tenantId, boolean tutti, Collection<UUID> siti, UUID siteId, String status, Instant from,
                     Instant to, String q, Pageable pageable);

    /** Altri DDT attivi con lo stesso fornitore e numero (avviso di doppione, non blocco). */
    @Query(value = """
            select count(*) from delivery_notes where tenant_id = :tenantId and deleted_at is null and id <> :id
              and lower(supplier_name) = lower(:supplier) and lower(number) = lower(:number)
            """, nativeQuery = true)
    int doppioni(UUID tenantId, UUID id, String supplier, String number);

    @Query(value = "select count(*) > 0 from sites where tenant_id = :tenantId and id = :siteId and deleted_at is null",
            nativeQuery = true)
    boolean cantiereEsiste(UUID tenantId, UUID siteId);

    /** Attività del Gantt di un cantiere, per le voci WBS (stesso ordine delle sorelle del Gantt). */
    @Query(value = """
            select cast(id as text) as id, cast(parent_id as text) as parentId, name as name
            from site_tasks where tenant_id = :tenantId and site_id = :siteId and deleted_at is null
            order by sort_order, start_date, name
            """, nativeQuery = true)
    List<Attivita> attivita(UUID tenantId, UUID siteId);

    @Query(value = "select count(*) from site_tasks where tenant_id = :tenantId and site_id = :siteId "
            + "and deleted_at is null and id in (:ids)", nativeQuery = true)
    int attivitaDelCantiere(UUID tenantId, UUID siteId, Collection<UUID> ids);

    /** Nomi dalla rubrica dell'azienda. */
    @Query(value = "select user_id as userId, coalesce(name, username, email) as name from app_users "
            + "where tenant_id = :tenantId and user_id in (:ids)", nativeQuery = true)
    List<Nome> nomi(UUID tenantId, Collection<String> ids);

    /** Il cantiere su cui lavora oggi la persona collegata all'utente: quello della sua squadra o, senza squadra, della scheda. */
    @Query(value = "select cast(c as text) from (select cantiere_persona(w.tenant_id, w.id, oggi_roma()) as c "
            + "from workers w where w.tenant_id = :tenantId and w.user_id = :utente and w.deleted_at is null) x "
            + "where c is not null limit 1", nativeQuery = true)
    Optional<String> cantiereDellaPersona(UUID tenantId, String utente);

    /** Stato della lettura con IA senza toccare {@code version}: non è una modifica del DDT. */
    @Modifying
    @Query(value = "update delivery_notes set ai_status = :stato, ai_error = :errore "
            + "where tenant_id = :tenantId and id = :id and deleted_at is null", nativeQuery = true)
    int statoLettura(UUID tenantId, UUID id, String stato, String errore);

    /**
     * Prenota la lettura automatica: solo un DDT da controllare mai letto, così due foto confermate insieme non
     * avviano due letture.
     */
    @Modifying
    @Query(value = "update delivery_notes set ai_status = 'pending', ai_error = null where tenant_id = :tenantId "
            + "and id = :id and deleted_at is null and status = 'to_review' and ai_status = 'none'", nativeQuery = true)
    int prenotaLettura(UUID tenantId, UUID id);

    /** Il DDT ha almeno una foto o un PDF arrivati (allegati confermati). */
    @Query(value = "select count(*) > 0 from attachments where tenant_id = :tenantId and entity_type = 'delivery_notes' "
            + "and entity_id = :id and deleted_at is null and sha256 is not null", nativeQuery = true)
    boolean haFoto(UUID tenantId, UUID id);

    interface Attivita {
        String getId();
        String getParentId();
        String getName();
    }

    interface Nome {
        String getUserId();
        String getName();
    }
}
