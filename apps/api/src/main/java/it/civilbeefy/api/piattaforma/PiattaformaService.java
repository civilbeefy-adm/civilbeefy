package it.civilbeefy.api.piattaforma;

import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ContrattoService;
import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ConfermaEliminazione;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoInput;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.SchedaTenantDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.TenantCreatoDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.TenantRiepilogoDto;
import it.civilbeefy.api.licenze.Funzionalita;
import it.civilbeefy.api.licenze.Licenza;
import it.civilbeefy.api.licenze.LicenzaRepository;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoTenant;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AggiornamentoUtente;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.AuditDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.LicenzaInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoTenantInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.NuovoUtenteInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.RuoloInput;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.TenantDto;
import it.civilbeefy.api.piattaforma.PiattaformaDtos.UtenteConPassword;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.NuovoUtenteTenant;
import it.civilbeefy.api.identita.RuoloAziendale;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.tenant.AccessoTenantService;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.StatoTenant;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import it.civilbeefy.api.tenant.TipoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Operazioni della console di piattaforma: aziende, licenze, utenti e registro.
 *
 * <p>Tutti gli accessi al database avvengono con {@code app.worker = 'platform-admin'}
 * ({@link ContestoWorker}): le policy RLS dedicate (V5) mostrano SOLO aziende, licenze e registro
 * di tutte le aziende; i dati di dominio restano invisibili. Ogni modifica viene registrata in
 * {@code platform_audit} con l'amministratore che l'ha fatta (mai password o segreti).
 */
@Service
public class PiattaformaService {

    static final String WORKER = "platform-admin";

    private final TenantRepository tenants;
    private final LicenzaRepository licenses;
    private final AmministrazioneIdentita identity;
    private final AccessoTenantService tenantAccess;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private final Clock clock;
    private final AnagraficaService anagrafica;
    private final ArchivioAllegati archivio;
    private final ContrattoService contratti;
    private final RuoliAziendaService ruoli;

    public PiattaformaService(TenantRepository tenants, LicenzaRepository licenses, AmministrazioneIdentita identity,
                           AccessoTenantService tenantAccess, JdbcTemplate jdbc, TransactionTemplate tx,
                           ObjectMapper json, Clock clock, AnagraficaService anagrafica, ArchivioAllegati archivio,
                           ContrattoService contratti, RuoliAziendaService ruoli) {
        this.ruoli = ruoli;
        this.contratti = contratti;
        this.anagrafica = anagrafica;
        this.archivio = archivio;
        this.tenants = tenants;
        this.licenses = licenses;
        this.identity = identity;
        this.tenantAccess = tenantAccess;
        this.jdbc = jdbc;
        this.tx = tx;
        this.json = json;
        this.clock = clock;
    }

    // --- Aziende e licenze ------------------------------------------------------------------------

    private static final Map<String, String> ORDINAMENTI = Map.of("name", "lower(t.name)", "createdAt", "t.created_at",
            "vatNumber", "p.vat_number", "status", "t.status");

    /** Elenco paginato (ADR 0014). {@code status}: active, suspended, archived o all; assente = tutte tranne le archiviate. */
    public PaginaDto<TenantRiepilogoDto> listTenants(int page, int size, String sort, String q, String status) {
        int pageSize = Math.max(1, Math.min(size, 100));
        int pageIndex = Math.max(0, page);
        String[] sortParts = (sort == null || sort.isBlank() ? "name,asc" : sort).split(",");
        String column = ORDINAMENTI.get(sortParts[0]);
        if (column == null) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Ordinamento non supportato: " + sortParts[0]);
        }
        String direction = sortParts.length > 1 && "desc".equalsIgnoreCase(sortParts[1]) ? "DESC" : "ASC";
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new java.util.ArrayList<>();
        if (status == null || status.isBlank()) {
            where.append(" AND t.status <> 'archived'");
        } else if (!"all".equals(status)) {
            if (!Set.of("active", "suspended", "expired", "archived").contains(status)) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Stato non valido: " + status);
            }
            where.append(" AND t.status = ?");
            args.add(status);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (t.name ILIKE ? OR t.slug ILIKE ? OR p.vat_number ILIKE ?)");
            String like = "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            args.add(like);
            args.add(like);
            args.add(like);
        }
        String from = " FROM tenants t LEFT JOIN tenant_profiles p ON p.tenant_id = t.id";
        record Riga(UUID id, String name, String slug, String status, String vat, Integer maxUsers, Instant createdAt) {
        }
        record Pagina(long total, List<Riga> rows) {
        }
        Pagina result = asPlatform(() -> {
            Long total = jdbc.queryForObject("SELECT count(*)" + from + where, Long.class, args.toArray());
            List<Object> rowArgs = new java.util.ArrayList<>(args);
            rowArgs.add(pageSize);
            rowArgs.add((long) pageIndex * pageSize);
            List<Riga> rows = jdbc.query("""
                    SELECT t.id, t.name, t.slug, t.status, p.vat_number, t.created_at,
                           (SELECT l.max_users FROM licenses l WHERE l.tenant_id = t.id
                            ORDER BY l.valid_from DESC LIMIT 1) AS max_users
                    """ + from + where + " ORDER BY " + column + " " + direction + ", t.id LIMIT ? OFFSET ?",
                    (rs, i) -> new Riga(rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("slug"),
                            rs.getString("status"), rs.getString("vat_number"), (Integer) rs.getObject("max_users"),
                            rs.getTimestamp("created_at").toInstant()), rowArgs.toArray());
            return new Pagina(total == null ? 0 : total, rows);
        });
        List<TenantRiepilogoDto> content = result.rows().parallelStream()
                .map(r -> new TenantRiepilogoDto(r.id(), r.name(), r.slug(), r.status(), r.vat(), r.maxUsers(),
                        usedUsers(r.id()), r.createdAt()))
                .toList();
        return new PaginaDto<>(content, pageIndex, pageSize, result.total(),
                (int) ((result.total() + pageSize - 1) / pageSize));
    }

    /** Utenti esistenti dell'azienda; -1 se il provider di identità non risponde (l'elenco resta consultabile). */
    private int usedUsers(UUID tenantId) {
        try {
            return identity.countUsers(tenantId);
        } catch (AmministrazioneIdentitaException e) {
            return -1;
        }
    }

    public SchedaTenantDto getScheda(UUID id) {
        return asPlatform(() -> scheda(requireTenant(id)));
    }

    private SchedaTenantDto scheda(Tenant t) {
        TenantDto d = toDto(t, currentLicense(t.getId()));
        return new SchedaTenantDto(d.id(), d.name(), d.slug(), d.kind(), d.status(), d.createdAt(), d.license(),
                anagrafica.profilo(t.getId()), anagrafica.contatti(t.getId()));
    }

    /**
     * Crea in un'unica operazione azienda, licenza, profilo, referenti e account {@code <sigla>.admin} nel provider
     * di identità, con i dati del referente principale. L'account conta come utente acquistato. Se il provider
     * fallisce, l'azienda non viene creata.
     */
    public TenantCreatoDto createTenant(NuovoTenantInput input, AmministratorePiattaforma admin) {
        validateFeatures(input.license().features());
        ProfiloInput profile = AnagraficaService.valida(input.profile());
        List<ContattoInput> contacts = AnagraficaService.validaContatti(input.contacts());
        asPlatform(() -> {
            if (tenants.existsById(input.id())) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Esiste già un'azienda con questo identificativo");
            }
            if (tenants.findAll().stream().anyMatch(t -> t.getSlug().equals(input.slug()))) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Sigla già usata da un'altra azienda");
            }
            Tenant tenant = tenants.save(new Tenant(input.id(), input.name().trim(), input.slug(), TipoTenant.CUSTOMER));
            LicenzaInput l = input.license();
            Instant now = clock.instant();
            validateValidity(now, l.validUntil());
            Licenza license = licenses.save(new Licenza(UUID.randomUUID(), tenant.getId(), l.plan().trim(), l.maxUsers(),
                    l.features(), l.aiQuotaMonthly(), now, l.validUntil()));
            tenants.flush();
            licenses.flush();
            ruoli.assicuraRuoli(tenant.getId());
            anagrafica.salvaProfilo(tenant.getId(), profile);
            for (ContattoInput c : contacts) {
                anagrafica.salvaContatto(tenant.getId(), UUID.randomUUID(), c);
            }
            audit(tenant.getId(), admin, "tenant.create", Map.of("name", tenant.getName(), "slug", tenant.getSlug(),
                    "vatNumber", profile.vatNumber(), "contacts", contacts.size(), "license", licenseDetails(license)));
            return null;
        });
        ContattoInput principale = contacts.stream().filter(ContattoInput::primary).findFirst().orElseThrow();
        String password = PasswordTemporanee.generate();
        UtenteTenant user;
        try {
            user = identity.createUser(input.id(), input.slug(), new NuovoUtenteTenant(input.slug() + ".admin",
                    principale.email(), principale.firstName(), principale.lastName(),
                    List.of(Ruolo.ADMIN.code())), password);
        } catch (RuntimeException e) {
            // Niente aziende a metà: senza account amministratore l'azienda non nasce.
            try {
                asPlatform(() -> {
                    jdbc.update("DELETE FROM tenants WHERE id = ?", input.id());
                    return null;
                });
            } catch (RuntimeException compensation) {
                e.addSuppressed(compensation);
            }
            throw e;
        }
        asPlatform(() -> {
            audit(input.id(), admin, "user.create", Map.of("userId", user.id(), "username", user.username(),
                    "roles", user.roles()));
            return null;
        });
        return new TenantCreatoDto(getScheda(input.id()), new UtenteConPassword(user, password));
    }

    public ProfiloDto updateProfile(UUID id, ProfiloInput input, AmministratorePiattaforma admin) {
        ProfiloInput profile = AnagraficaService.valida(input);
        return asPlatform(() -> {
            requireTenant(id);
            ProfiloDto before = anagrafica.profilo(id);
            anagrafica.salvaProfilo(id, profile);
            ProfiloDto after = anagrafica.profilo(id);
            // Nel registro solo i nomi dei campi cambiati, mai i valori.
            Map<String, Object> changes = new LinkedHashMap<>();
            if (before == null) {
                changes.put("created", true);
            } else {
                Map<String, Object> was = json.convertValue(before, new TypeReference<>() {
                });
                Map<String, Object> now = json.convertValue(after, new TypeReference<>() {
                });
                now.forEach((field, value) -> {
                    if (!java.util.Objects.equals(was.get(field), value)) {
                        changes.put(field, "modificato");
                    }
                });
            }
            if (!changes.isEmpty()) {
                audit(id, admin, "profile.update", changes);
            }
            return after;
        });
    }

    public List<ContattoDto> saveContact(UUID tenantId, UUID contactId, ContattoInput input, AmministratorePiattaforma admin) {
        return asPlatform(() -> {
            requireTenant(tenantId);
            anagrafica.salvaContatto(tenantId, contactId, input);
            audit(tenantId, admin, "contact.save", Map.of("contactId", contactId, "primary", input.primary()));
            return anagrafica.contatti(tenantId);
        });
    }

    public void deleteContact(UUID tenantId, UUID contactId, UUID newPrimary, AmministratorePiattaforma admin) {
        asPlatform(() -> {
            requireTenant(tenantId);
            if (anagrafica.eliminaContatto(tenantId, contactId, newPrimary)) {
                audit(tenantId, admin, "contact.delete", Map.of("contactId", contactId));
            }
            return null;
        });
    }

    /**
     * Eliminazione definitiva (fine rapporto): solo per aziende archiviate e con la ragione sociale digitata.
     * Ordine (ADR 0031 e 0032): file in S3 (allegati e contratti), utenti e ruoli nel provider di identità, poi il database; la voce minima in
     * {@code tenant_deletions} sopravvive. Ripetibile: dopo l'eliminazione un nuovo {@code DELETE} non ha effetti.
     */
    public void deleteTenant(UUID id, ConfermaEliminazione confirm, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> tenants.findById(id).orElse(null));
        if (tenant == null) {
            Integer done = asPlatform(() -> jdbc.queryForObject(
                    "SELECT count(*) FROM tenant_deletions WHERE tenant_id = ?", Integer.class, id));
            if (done != null && done > 0) {
                return;
            }
            throw PiattaformaException.tenantNotFound();
        }
        if (tenant.getStatus() != StatoTenant.ARCHIVED) {
            throw new PiattaformaException(HttpStatus.CONFLICT, "Si può eliminare definitivamente solo un'azienda archiviata");
        }
        if (!tenant.getName().equals(confirm.confirmName().trim())) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "La ragione sociale digitata non corrisponde");
        }
        // Prima i file (il passo che più facilmente fallisce per i permessi), poi gli utenti: un errore qui
        // lascia l'azienda archiviata con i suoi utenti e l'operazione si può ripetere.
        // I contratti stanno in un bucket separato (ADR 0032): passo dedicato, prima del database.
        contratti.eliminaFile(id, Boolean.TRUE.equals(asPlatform(() -> contratti.haFile(id))));
        archivio.eliminaTutti(id);
        identity.eliminaAzienda(id, tenant.getSlug());
        asPlatform(() -> {
            // Lo storico economico resta (ADR 0033): ragione sociale e P.IVA per renderlo leggibile.
            jdbc.update("""
                    INSERT INTO tenant_economic_holders (tenant_id, name, vat_number)
                    SELECT t.id, t.name, (SELECT p.vat_number FROM tenant_profiles p WHERE p.tenant_id = t.id)
                    FROM tenants t WHERE t.id = ?
                      AND (EXISTS (SELECT 1 FROM tenant_pricing WHERE tenant_id = t.id)
                           OR EXISTS (SELECT 1 FROM tenant_payment_dues WHERE tenant_id = t.id))
                    ON CONFLICT (tenant_id) DO NOTHING
                    """, id);
            jdbc.update("DELETE FROM tenant_billing_state WHERE tenant_id = ?", id);
            jdbc.update("""
                    INSERT INTO tenant_deletions (tenant_id, name, deleted_by, deleted_by_name)
                    VALUES (?, ?, ?, ?) ON CONFLICT (tenant_id) DO NOTHING
                    """, id, tenant.getName(), admin.id(), admin.name());
            jdbc.update("DELETE FROM tenants WHERE id = ?", id);
            return null;
        });
        tenantAccess.evict(id);
    }

    public TenantDto updateTenant(UUID id, AggiornamentoTenant update, AmministratorePiattaforma admin) {
        TenantDto result = asPlatform(() -> {
            Tenant tenant = requireTenant(id);
            Map<String, Object> details = new LinkedHashMap<>();
            if (!tenant.getName().equals(update.name().trim())) {
                details.put("name", Map.of("from", tenant.getName(), "to", update.name().trim()));
                tenant.rename(update.name().trim());
            }
            StatoTenant status = StatoTenant.valueOf(update.status().toUpperCase());
            String action = "tenant.update";
            if (tenant.getStatus() != status) {
                details.put("status", Map.of("from", code(tenant.getStatus()), "to", code(status)));
                action = switch (status) {
                    case SUSPENDED -> "tenant.suspend";
                    case ARCHIVED -> "tenant.archive";
                    default -> "tenant.activate";
                };
                tenant.setStatus(status);
            }
            tenants.saveAndFlush(tenant);
            if (!details.isEmpty()) {
                audit(id, admin, action, details);
            }
            return toDto(tenant, currentLicense(id));
        });
        tenantAccess.evict(id);
        return result;
    }

    public TenantDto updateLicense(UUID id, LicenzaInput input, AmministratorePiattaforma admin) {
        validateFeatures(input.features());
        asPlatform(() -> requireTenant(id));
        Licenza current = asPlatform(() -> currentLicense(id));
        if (current == null || input.maxUsers() < current.getMaxUsers()) {
            // Il controllo serve solo quando si riduce il numero acquistato: le altre modifiche non dipendono da Keycloak.
            int existing = identity.countUsers(id);
            if (input.maxUsers() < existing) {
                throw new PiattaformaException(HttpStatus.CONFLICT, "Gli utenti esistenti sono " + existing
                        + ": disattivane prima di impostare un numero inferiore (" + input.maxUsers() + ")");
            }
        }
        return asPlatform(() -> {
            Tenant tenant = requireTenant(id);
            Licenza license = currentLicense(id);
            Instant now = clock.instant();
            if (license == null) {
                validateValidity(now, input.validUntil());
                license = new Licenza(UUID.randomUUID(), id, input.plan().trim(), input.maxUsers(), input.features(),
                        input.aiQuotaMonthly(), now, input.validUntil());
            } else {
                if (license.getSignature() != null) {
                    throw new PiattaformaException(HttpStatus.CONFLICT, "Licenza offline firmata: si sostituisce con una nuova licenza, non si modifica");
                }
                validateValidity(license.getValidFrom(), input.validUntil());
                license.update(input.plan().trim(), input.maxUsers(), input.features(), input.aiQuotaMonthly(),
                        input.validUntil());
            }
            licenses.saveAndFlush(license);
            audit(id, admin, "license.update", licenseDetails(license));
            return toDto(tenant, license);
        });
    }

    // --- Utenti -----------------------------------------------------------------------------------

    public List<UtenteTenant> listUsers(UUID tenantId) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        return identity.listUsers(tenantId, tenant.getSlug());
    }

    public UtenteConPassword createUser(UUID tenantId, NuovoUtenteInput input, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        AmministrazioneIdentita.validaRuoli(input.roles(), tenant.getSlug());
        Licenza license = asPlatform(() -> currentLicense(tenantId));
        int maxUsers = license == null ? 0 : license.getMaxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new PiattaformaException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti della licenza (" + maxUsers + "): aumentalo o disattiva un utente");
        }
        String password = PasswordTemporanee.generate();
        UtenteTenant user = identity.createUser(tenantId, tenant.getSlug(), new NuovoUtenteTenant(input.username().trim(),
                input.email().trim(), input.firstName().trim(), input.lastName().trim(), input.roles()), password);
        asPlatform(() -> {
            audit(tenantId, admin, "user.create", Map.of("userId", user.id(), "username", user.username(),
                    "roles", input.roles()));
            return null;
        });
        return new UtenteConPassword(user, password);
    }

    public UtenteTenant updateUser(UUID tenantId, String userId, AggiornamentoUtente update, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        if (update.roles() != null) {
            AmministrazioneIdentita.validaRuoli(update.roles(), tenant.getSlug());
        }
        UtenteTenant user = identity.updateUser(tenantId, tenant.getSlug(), userId, update.enabled(), update.roles());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("userId", user.id());
        details.put("username", user.username());
        if (update.enabled() != null) {
            details.put("enabled", update.enabled());
        }
        if (update.roles() != null) {
            details.put("roles", update.roles());
        }
        String action = update.enabled() == null ? "user.role" : update.enabled() ? "user.enable" : "user.disable";
        asPlatform(() -> {
            audit(tenantId, admin, action, details);
            return null;
        });
        return user;
    }

    public String resetPassword(UUID tenantId, String userId, AmministratorePiattaforma admin) {
        asPlatform(() -> requireTenant(tenantId));
        String password = PasswordTemporanee.generate();
        identity.resetPassword(tenantId, userId, password);
        asPlatform(() -> {
            audit(tenantId, admin, "user.password-reset", Map.of("userId", userId));
            return null;
        });
        return password;
    }

    // --- Ruoli personalizzati (ADR 0025) ---------------------------------------------------------------

    public List<RuoloDto> listRoles(UUID tenantId) {
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        return identity.listRoles(slug).stream().map(r -> toDto(slug, r)).toList();
    }

    public RuoloDto saveRole(UUID tenantId, String name, RuoloInput input, AmministratorePiattaforma admin) {
        requireShortName(name);
        for (String permission : input.permissions()) {
            if (Permesso.fromCode(permission).isEmpty()) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Permesso sconosciuto: " + permission);
            }
        }
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        RuoloAziendale role = identity.saveRole(slug, AmministrazioneIdentita.nomeRuolo(slug, name), input.permissions());
        asPlatform(() -> {
            audit(tenantId, admin, "role.save", Map.of("name", name, "permissions", role.permissions()));
            return null;
        });
        return toDto(slug, role);
    }

    public void deleteRole(UUID tenantId, String name, AmministratorePiattaforma admin) {
        requireShortName(name);
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        if (identity.deleteRole(slug, AmministrazioneIdentita.nomeRuolo(slug, name))) {
            asPlatform(() -> {
                audit(tenantId, admin, "role.delete", Map.of("name", name));
                return null;
            });
        }
    }

    private static RuoloDto toDto(String slug, RuoloAziendale role) {
        return new RuoloDto(role.name().substring(slug.length() + 1), role.permissions());
    }

    private static void requireShortName(String name) {
        if (!AmministrazioneIdentita.NOME_BREVE.matcher(name).matches()) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST,
                    "Nome del ruolo non valido: 2-40 caratteri tra minuscole, cifre e trattini");
        }
    }

    // --- Registro ---------------------------------------------------------------------------------

    public List<AuditDto> audit(UUID tenantId) {
        return asPlatform(() -> {
            requireTenant(tenantId);
            return jdbc.query("""
                    SELECT id, actor_name, action, details::text AS details, created_at
                    FROM platform_audit WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200
                    """, (rs, i) -> new AuditDto(rs.getObject("id", UUID.class), rs.getString("actor_name"),
                    rs.getString("action"), parse(rs.getString("details")),
                    rs.getTimestamp("created_at").toInstant()), tenantId);
        });
    }

    // --- Dettagli ---------------------------------------------------------------------------------

    <T> T asPlatform(java.util.function.Supplier<T> work) {
        return ContestoWorker.callAs(WORKER, () -> tx.execute(status -> work.get()));
    }

    Tenant requireTenant(UUID id) {
        return tenants.findById(id).orElseThrow(PiattaformaException::tenantNotFound);
    }

    /** Utenti acquistati (licenza più recente), o {@code null} se l'azienda non ha licenze. */
    Integer utentiAcquistati(UUID tenantId) {
        Licenza license = currentLicense(tenantId);
        return license == null ? null : license.getMaxUsers();
    }

    private Licenza currentLicense(UUID tenantId) {
        return licenses.findByTenantIdOrderByValidFromDesc(tenantId).stream().findFirst().orElse(null);
    }

    void audit(UUID tenantId, AmministratorePiattaforma admin, String action, Map<String, Object> details) {
        try {
            jdbc.update("""
                    INSERT INTO platform_audit (id, tenant_id, actor_id, actor_name, action, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, admin.id(), admin.name(), action, json.writeValueAsString(details));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private Map<String, Object> parse(String details) {
        try {
            return json.readValue(details, new TypeReference<>() {
            });
        } catch (JsonProcessingException e) {
            return Map.of();
        }
    }

    private static void validateFeatures(Set<String> features) {
        for (String feature : features) {
            if (!Funzionalita.ALL.contains(feature)) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Funzionalità sconosciuta: " + feature);
            }
        }
    }

    private static void validateValidity(Instant validFrom, Instant validUntil) {
        if (validUntil != null && !validUntil.isAfter(validFrom)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "La scadenza deve essere successiva all'inizio della licenza");
        }
    }

    private static Map<String, Object> licenseDetails(Licenza l) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("plan", l.getPlan());
        details.put("maxUsers", l.getMaxUsers());
        details.put("features", l.getFeatures().stream().sorted().toList());
        details.put("aiQuotaMonthly", l.getAiQuotaMonthly());
        details.put("validUntil", l.getValidUntil() == null ? null : l.getValidUntil().toString());
        return details;
    }

    private static String code(StatoTenant status) {
        return status.name().toLowerCase();
    }

    private static TenantDto toDto(Tenant t, Licenza l) {
        LicenzaDto license = l == null ? null : new LicenzaDto(l.getPlan(), l.getMaxUsers(),
                l.getFeatures(), l.getAiQuotaMonthly(), l.getValidFrom(), l.getValidUntil());
        return new TenantDto(t.getId(), t.getName(), t.getSlug(), t.getKind().name().toLowerCase(),
                code(t.getStatus()), t.getCreatedAt(), license);
    }
}
