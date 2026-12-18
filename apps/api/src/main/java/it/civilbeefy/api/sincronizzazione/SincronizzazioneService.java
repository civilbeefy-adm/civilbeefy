package it.civilbeefy.api.sincronizzazione;

import java.io.IOException;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Predicate;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.allegati.Allegato;
import it.civilbeefy.api.allegati.AllegatoDto;
import it.civilbeefy.api.allegati.AllegatoRepository;
import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.cantieri.AmbitoCantieri;
import it.civilbeefy.api.cantieri.Cantiere;
import it.civilbeefy.api.cantieri.CantiereDto;
import it.civilbeefy.api.cantieri.CantiereRepository;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * {@code GET /api/sync/changes}: sincronizzazione incrementale lato server (voce 1.2 della
 * roadmap). Il client (voce 1.3, non qui) chiamerà questo endpoint con il cursore ricevuto
 * l'ultima volta e applicherà localmente le righe restituite, comprese le cancellazioni.
 *
 * <p>Entità incluse: le tabelle con cancellazione logica e {@code updated_at} (ADR 0018). Oggi solo
 * {@code attachments} e {@code sites} (cantieri, voce 1.9); ogni nuova entità di dominio si aggiunge in {@link #changes} con un
 * {@code syncEntity(...)}, come l'esempio degli allegati, e il suo {@code entityType} in
 * {@code PermessiEntitaDominio}. {@code notifications} resta fuori: non ha quelle colonne (è
 * un registro di soli inserimenti, con stato di lettura a parte) e ha già un proprio canale
 * (campanella + outbox, vedi {@code docs/architettura.md}).
 *
 * <p>Ogni entità compare nella risposta solo se l'utente ha il permesso di lettura corrispondente:
 * l'endpoint ne copre più di una, quindi il controllo non può stare in un unico
 * {@code @PreAuthorize} e si fa qui, entità per entità (difesa in profondità, la stessa idea di
 * {@code ContestoTenant.require()} nei servizi che filtrano già per RLS). Per {@code attachments},
 * {@code attachments:read} da solo non basta: ogni riga si filtra anche per il permesso di
 * lettura della sua {@code entityType} (stessa mappa di {@code AllegatoService}, via
 * {@code PermessiEntitaDominio}) — altrimenti un ruolo con solo {@code attachments:read} vedrebbe,
 * da qui, i metadati degli allegati di entità che non può leggere direttamente.
 */
@Service
public class SincronizzazioneService {

    static final int DEFAULT_LIMIT = 500;
    static final int MAX_LIMIT = 2000;

    /** Permesso di lettura dei cantieri: lo stesso di {@code GET /api/sites}. */
    static final String CANTIERI_VIEW = "cantieri-elenco:view";

    private final ObjectMapper objectMapper;
    private final AllegatoRepository attachmentsRepo;
    private final CantiereRepository sitesRepo;
    private final AmbitiDati ambiti;

    public SincronizzazioneService(ObjectMapper objectMapper, AllegatoRepository attachmentsRepo,
                                   CantiereRepository sitesRepo, AmbitiDati ambiti) {
        this.objectMapper = objectMapper;
        this.attachmentsRepo = attachmentsRepo;
        this.sitesRepo = sitesRepo;
        this.ambiti = ambiti;
    }

    @Transactional(readOnly = true)
    public ModificheDto changes(String rawCursor, Integer rawLimit, Set<String> authorities) {
        UUID tenantId = ContestoTenant.require();
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        String utente = authentication == null ? null : authentication.getName();
        Map<String, VoceCursore> cursorIn = decodeCursor(rawCursor);
        int limit = rawLimit == null ? DEFAULT_LIMIT : Math.max(1, Math.min(rawLimit, MAX_LIMIT));

        Map<String, VoceCursore> cursorOut = new LinkedHashMap<>();
        Map<String, List<ModificaDto>> entities = new LinkedHashMap<>();
        boolean hasMore = false;

        hasMore |= syncEntity("attachments", Permesso.ATTACHMENTS_READ.code(), authorities, cursorIn, cursorOut, entities,
                limit, (after, pageable) -> attachmentsRepo.findChangesSince(tenantId, after.updatedAt(), after.id(), pageable),
                Allegato::getId, Allegato::getUpdatedAt, Allegato::getVersion, Allegato::isDeleted,
                AllegatoDto::from,
                attachment -> hasEntityReadPermission(attachment.getEntityType(), attachment.getEntityId(), utente, authorities));

        // Cantieri: solo quelli nell'ambito dell'utente (come GET /api/sites). Le cancellazioni passano sempre:
        // sono senza dati (solo id) e l'ambito «assegnati» non conta più un cantiere cancellato, quindi filtrarle
        // lascerebbe sul dispositivo una copia di un cantiere che non esiste più. Un cantiere uscito dall'ambito
        // senza essere cancellato sparisce dalla copia locale alla prossima lettura dell'elenco (CantieriService.load).
        if (authorities.contains(CANTIERI_VIEW)) {
            AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, AmbitoCantieri.TIPO);
            hasMore |= syncEntity("sites", CANTIERI_VIEW, authorities, cursorIn, cursorOut, entities, limit,
                    (after, pageable) -> sitesRepo.findChangesSince(tenantId, after.updatedAt(), after.id(), pageable),
                    Cantiere::getId, Cantiere::getUpdatedAt, Cantiere::getVersion, Cantiere::isDeleted,
                    CantiereDto::from,
                    site -> site.isDeleted() || ambito.consente(site.getId()));
        }

        return new ModificheDto(encodeCursor(cursorOut), hasMore, entities);
    }

    /** Come l'overload con {@code visible}, ma senza filtro di riga: ogni riga letta è nella risposta. */
    private <T> boolean syncEntity(String entityName, String readPermission, Set<String> authorities,
                                   Map<String, VoceCursore> cursorIn, Map<String, VoceCursore> cursorOut,
                                   Map<String, List<ModificaDto>> out, int limit, RichiestaModifiche<T> query,
                                   Function<T, UUID> idOf, Function<T, Instant> updatedAtOf,
                                   Function<T, Long> versionOf, Function<T, Boolean> deletedOf,
                                   Function<T, Object> dataOf) {
        return syncEntity(entityName, readPermission, authorities, cursorIn, cursorOut, out, limit, query, idOf,
                updatedAtOf, versionOf, deletedOf, dataOf, row -> true);
    }

    /**
     * Interroga, pagina e mappa un'entità, se l'utente ha il permesso di lettura corrispondente.
     * Richiede {@code limit + 1} righe per sapere se ce ne sono altre senza una {@code COUNT}
     * separata. Se non ci sono risultati il cursore dell'entità resta quello in ingresso: non
     * c'è nulla da far avanzare, e la prossima chiamata ripartirà dallo stesso punto.
     *
     * <p>{@code visible} filtra le singole righe (es. {@code attachments}, per il permesso della
     * loro {@code entityType}): il cursore avanza comunque fino all'ultima riga <strong>letta</strong>
     * (non solo quelle visibili), altrimenti una riga non visibile bloccherebbe per sempre
     * l'avanzamento di tutte quelle dopo di lei.
     *
     * @return vero se questa entità ha raggiunto il limite di pagina (altre modifiche in coda)
     */
    private <T> boolean syncEntity(String entityName, String readPermission, Set<String> authorities,
                                   Map<String, VoceCursore> cursorIn, Map<String, VoceCursore> cursorOut,
                                   Map<String, List<ModificaDto>> out, int limit, RichiestaModifiche<T> query,
                                   Function<T, UUID> idOf, Function<T, Instant> updatedAtOf,
                                   Function<T, Long> versionOf, Function<T, Boolean> deletedOf,
                                   Function<T, Object> dataOf, Predicate<T> visible) {
        if (!authorities.contains(readPermission)) {
            return false;
        }
        VoceCursore after = cursorIn.getOrDefault(entityName, VoceCursore.BEGINNING);
        Pageable page = PageRequest.of(0, limit + 1);
        List<T> rows = query.fetch(after, page);

        boolean hasMore = rows.size() > limit;
        List<T> changed = hasMore ? rows.subList(0, limit) : rows;
        out.put(entityName, changed.stream()
                .filter(visible)
                .map(row -> new ModificaDto(idOf.apply(row), updatedAtOf.apply(row), versionOf.apply(row),
                        deletedOf.apply(row), deletedOf.apply(row) ? null : dataOf.apply(row)))
                .toList());
        cursorOut.put(entityName, changed.isEmpty() ? after
                : new VoceCursore(updatedAtOf.apply(changed.get(changed.size() - 1)),
                        idOf.apply(changed.get(changed.size() - 1))));
        return hasMore;
    }

    /** Permesso di lettura dell'entità a cui un allegato è appeso (vedi {@code AllegatoService}). */
    private static boolean hasEntityReadPermission(String entityType, UUID entityId, String utente,
                                                   Set<String> authorities) {
        PermessiEntitaDominio.PermessiEntita permissions = PermessiEntitaDominio.of(entityType);
        return permissions != null && permissions.consente(entityId, utente, authorities, false);
    }

    private Map<String, VoceCursore> decodeCursor(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            byte[] json = Base64.getUrlDecoder().decode(raw);
            return objectMapper.readValue(json, new TypeReference<Map<String, VoceCursore>>() {
            });
        } catch (IllegalArgumentException | IOException e) {
            throw new CursoreNonValidoException("Cursore di sincronizzazione non valido", e);
        }
    }

    private String encodeCursor(Map<String, VoceCursore> cursor) {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(objectMapper.writeValueAsBytes(cursor));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Impossibile codificare il cursore di sincronizzazione", e);
        }
    }

    @FunctionalInterface
    private interface RichiestaModifiche<T> {
        List<T> fetch(VoceCursore after, Pageable pageable);
    }
}
