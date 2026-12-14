package it.civilbeefy.api.piattaforma;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.accesso.GestioneRuoliDtos;
import it.civilbeefy.api.accesso.GestioneRuoliService;
import it.civilbeefy.api.accesso.ModelliRuolo;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.allegati.ArchivioAllegati;
import it.civilbeefy.api.contratti.ContrattoService;
import it.civilbeefy.api.condiviso.PaginaDto;
import it.civilbeefy.api.economia.EconomiaService;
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
    private final GestioneRuoliService gestioneRuoli;

    public PiattaformaService(TenantRepository tenants, LicenzaRepository licenses, AmministrazioneIdentita identity,
                           AccessoTenantService tenantAccess, JdbcTemplate jdbc, TransactionTemplate tx,
                           ObjectMapper json, Clock clock, AnagraficaService anagrafica, ArchivioAllegati archivio,
                           ContrattoService contratti, RuoliAziendaService ruoli, GestioneRuoliService gestioneRuoli) {
        this.ruoli = ruoli;
        this.gestioneRuoli = gestioneRuoli;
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
        record Riga(UUID id, String name, String slug, String status, String vat, Integer maxUsers, Instant createdAt,
                    LocalDate oldestOverdue) {
        }
        record Pagina(long total, List<Riga> rows) {
        }
        LocalDate today = LocalDate.now(clock.withZone(EconomiaPiattaformaService.FUSO));
        Pagina result = asPlatform(() -> {
            Long total = jdbc.queryForObject("SELECT count(*)" + from + where, Long.class, args.toArray());
            List<Object> rowArgs = new java.util.ArrayList<>();
            rowArgs.add(today);
            rowArgs.addAll(args);
            rowArgs.add(pageSize);
            rowArgs.add((long) pageIndex * pageSize);
            List<Riga> rows = jdbc.query("""
                    SELECT t.id, t.name, t.slug, t.status, p.vat_number, t.created_at,
                           (SELECT l.max_users FROM licenses l WHERE l.tenant_id = t.id
                            ORDER BY l.valid_from DESC LIMIT 1) AS max_users,
                           (SELECT min(d.due_on) FROM tenant_payment_dues d
                            WHERE d.tenant_id = t.id AND d.status = 'open' AND d.due_on < ?
                              AND d.amount_gross > COALESCE((SELECT sum(r.amount) FROM tenant_payment_receipts r
                                                             WHERE r.due_id = d.id), 0)) AS oldest_overdue
                    """ + from + where + " ORDER BY " + column + " " + direction + ", t.id LIMIT ? OFFSET ?",
                    (rs, i) -> new Riga(rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("slug"),
                            rs.getString("status"), rs.getString("vat_number"), (Integer) rs.getObject("max_users"),
                            rs.getTimestamp("created_at").toInstant(),
                            rs.getDate("oldest_overdue") == null ? null : rs.getDate("oldest_overdue").toLocalDate()),
                    rowArgs.toArray());
            return new Pagina(total == null ? 0 : total, rows);
        });
        List<TenantRiepilogoDto> content = result.rows().parallelStream()
                .map(r -> new TenantRiepilogoDto(r.id(), r.name(), r.slug(), r.status(), r.vat(), r.maxUsers(),
                        usedUsers(r.id()), r.createdAt(), r.oldestOverdue() == null ? null
                                : (int) ChronoUnit.DAYS.between(r.oldestOverdue(), today)))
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
        UtenteTenant creato;
        try {
            creato = identity.createUser(input.id(), new NuovoUtenteTenant(
                    principale.email(), principale.firstName(), principale.lastName()), password);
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
        // Il primo amministratore è titolare del ruolo di sistema nel database: senza non avrebbe permessi. Prima il
        // provider, poi il database; se il database fallisce l'azienda non nasce (niente aziende a metà).
        UtenteTenant user = conRuoli(creato, List.of(ModelliRuolo.CODICE_SISTEMA));
        try {
            ContestoWorker.callAs(WORKER, () -> {
                ruoliAzienda(input.id(), admin).assegna(ModelliRuolo.CODICE_SISTEMA, creato.id());
                return null;
            });
        } catch (RuntimeException e) {
            try {
                identity.eliminaAzienda(input.id());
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
        identity.eliminaAzienda(id);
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
                if (tenant.getStatus() == StatoTenant.SUSPENDED && status == StatoTenant.ACTIVE) {
                    registraRiattivazione(id);
                }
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

    /** Nome breve di un ruolo personalizzato: minuscole, cifre e trattini. */
    private static final java.util.regex.Pattern NOME_BREVE = java.util.regex.Pattern.compile("[a-z0-9-]{2,40}");

    public List<UtenteTenant> listUsers(UUID tenantId) {
        asPlatform(() -> requireTenant(tenantId));
        return conRuoliDelDatabase(tenantId, identity.listUsers(tenantId));
    }

    /**
     * I ruoli degli utenti vengono solo dal database (ADR 0035): i codici dei ruoli di sistema e standard come
     * sono, i personalizzati con il nome completo {@code <sigla>.<nome>} che usa la console.
     */
    private List<UtenteTenant> conRuoliDelDatabase(UUID tenantId, List<UtenteTenant> utenti) {
        String slug = asPlatform(() -> requireTenant(tenantId)).getSlug();
        return ContestoWorker.callAs(WORKER, () -> {
            var ruoliAz = ruoliAzienda(tenantId, null);
            java.util.Set<String> personalizzati = ruoliAz.elenca().stream().filter(r -> "custom".equals(r.kind()))
                    .map(GestioneRuoliDtos.RuoloDto::code).collect(java.util.stream.Collectors.toSet());
            Map<String, List<String>> perUtente = ruoliAz.ruoliPerUtente();
            return utenti.stream().map(u -> conRuoli(u, perUtente.getOrDefault(u.id(), List.of()).stream()
                    .map(c -> personalizzati.contains(c) ? slug + "." + c : c).toList())).toList();
        });
    }

    private static UtenteTenant conRuoli(UtenteTenant u, List<String> ruoli) {
        return new UtenteTenant(u.id(), u.username(), u.email(), u.firstName(), u.lastName(), u.enabled(), ruoli,
                u.createdAt());
    }

    /**
     * Codici dei ruoli nel database dai nomi usati dalla console ({@code <sigla>.<nome>} per i personalizzati).
     * Almeno un ruolo, senza ripetizioni; l'esistenza la verifica il chiamante sul database.
     */
    private static java.util.Set<String> codiciRuoli(List<String> roles, String slug) {
        if (roles == null || roles.isEmpty()) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Serve almeno un ruolo");
        }
        java.util.Set<String> codici = new java.util.LinkedHashSet<>();
        for (String r : roles) {
            String codice = r != null && r.startsWith(slug + ".") ? r.substring(slug.length() + 1) : r;
            if (codice == null || codice.isBlank() || (r.startsWith(slug + ".") && !NOME_BREVE.matcher(codice).matches())) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Ruolo non valido: " + r);
            }
            if (!codici.add(codice)) {
                throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Ruoli ripetuti");
            }
        }
        return codici;
    }

    /**
     * Crea l'utente nel provider (solo identità) e ne scrive i ruoli nel database. Prima si verifica che i ruoli
     * esistano, per non lasciare un utente a metà.
     */
    public UtenteConPassword createUser(UUID tenantId, NuovoUtenteInput input, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        java.util.Set<String> codici = codiciRuoli(input.roles(), tenant.getSlug());
        java.util.Set<String> esistenti = ContestoWorker.callAs(WORKER, () -> ruoliAzienda(tenantId, null).elenca())
                .stream().map(GestioneRuoliDtos.RuoloDto::code).collect(java.util.stream.Collectors.toSet());
        if (!esistenti.containsAll(codici)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Ruolo inesistente");
        }
        Licenza license = asPlatform(() -> currentLicense(tenantId));
        int maxUsers = license == null ? 0 : license.getMaxUsers();
        if (identity.countUsers(tenantId) >= maxUsers) {
            throw new PiattaformaException(HttpStatus.CONFLICT,
                    "Raggiunto il numero massimo di utenti della licenza (" + maxUsers + "): aumentalo o disattiva un utente");
        }
        String password = PasswordTemporanee.generate();
        UtenteTenant created = identity.createUser(tenantId, new NuovoUtenteTenant(input.email().trim(),
                input.firstName().trim(), input.lastName().trim()), password);
        try {
            ContestoWorker.callAs(WORKER, () -> {
                ruoliAzienda(tenantId, admin).impostaRuoli(created.id(), codici);
                return null;
            });
        } catch (RuntimeException e) {
            // Un ruolo tolto tra la verifica e la scrittura: l'utente non resta attivo senza ruoli.
            try {
                identity.updateUser(tenantId, created.id(), false);
            } catch (RuntimeException compensation) {
                e.addSuppressed(compensation);
            }
            throw e;
        }
        UtenteTenant user = conRuoliDelDatabase(tenantId, List.of(created)).get(0);
        asPlatform(() -> {
            audit(tenantId, admin, "user.create", Map.of("userId", user.id(), "username", user.username(),
                    "roles", input.roles()));
            return null;
        });
        return new UtenteConPassword(user, password);
    }

    /**
     * Attiva/disattiva l'utente e ne sostituisce i ruoli. I ruoli stanno solo nel database: si scrivono prima, e
     * se un ruolo non esiste o la regola dell'ultimo titolare lo vieta il provider non è toccato.
     */
    public UtenteTenant updateUser(UUID tenantId, String userId, AggiornamentoUtente update, AmministratorePiattaforma admin) {
        Tenant tenant = asPlatform(() -> requireTenant(tenantId));
        if (update.roles() != null) {
            java.util.Set<String> codici = codiciRuoli(update.roles(), tenant.getSlug());
            identity.listUsers(tenantId).stream().filter(u -> u.id().equals(userId)).findFirst()
                    .orElseThrow(() -> new AmministrazioneIdentitaException(
                            AmministrazioneIdentitaException.Kind.NOT_FOUND, "Utente non trovato"));
            ContestoWorker.callAs(WORKER, () -> {
                ruoliAzienda(tenantId, admin).impostaRuoli(userId, codici);
                return null;
            });
        }
        UtenteTenant user = identity.updateUser(tenantId, userId, update.enabled());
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
        return conRuoliDelDatabase(tenantId, List.of(user)).get(0);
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

    /** Ruoli personalizzati dell'azienda, dal database (voce 2.6). */
    public List<RuoloDto> listRoles(UUID tenantId) {
        asPlatform(() -> requireTenant(tenantId));
        return ContestoWorker.callAs(WORKER, () -> ruoliAzienda(tenantId, null).elenca()).stream()
                .filter(r -> "custom".equals(r.kind()))
                .map(r -> new RuoloDto(r.code(), r.permissions().stream().sorted().toList())).toList();
    }

    /** Assegnazioni dei ruoli nel database: solo {@code sub} e codici, nessun dato personale. */
    public List<GestioneRuoliDtos.AssegnazioneDto> assegnazioniRuoli(UUID tenantId) {
        asPlatform(() -> requireTenant(tenantId));
        return ContestoWorker.callAs(WORKER, () -> ruoliAzienda(tenantId, null).assegnazioni());
    }

    public RuoloDto saveRole(UUID tenantId, String name, RuoloInput input, AmministratorePiattaforma admin) {
        requireShortName(name);
        asPlatform(() -> requireTenant(tenantId));
        GestioneRuoliDtos.RuoloDto role = ContestoWorker.callAs(WORKER,
                () -> ruoliAzienda(tenantId, admin).salva(name, input.permissions()));
        return new RuoloDto(role.code(), role.permissions().stream().sorted().toList());
    }

    public void deleteRole(UUID tenantId, String name, AmministratorePiattaforma admin) {
        requireShortName(name);
        asPlatform(() -> requireTenant(tenantId));
        ContestoWorker.callAs(WORKER, () -> {
            ruoliAzienda(tenantId, admin).elimina(name);
            return null;
        });
    }

    /** Assegna a un utente un ruolo dell'azienda (di qualunque tipo) nel database. Idempotente. */
    public void assignRole(UUID tenantId, String code, String userId, AmministratorePiattaforma admin) {
        asPlatform(() -> requireTenant(tenantId));
        ContestoWorker.callAs(WORKER, () -> {
            ruoliAzienda(tenantId, admin).assegna(code, userId);
            return null;
        });
    }

    /** Toglie il ruolo; l'ultimo titolare del ruolo di sistema non può perderlo (409). Idempotente. */
    public void unassignRole(UUID tenantId, String code, String userId, AmministratorePiattaforma admin) {
        asPlatform(() -> requireTenant(tenantId));
        ContestoWorker.callAs(WORKER, () -> {
            ruoliAzienda(tenantId, admin).togli(code, userId);
            return null;
        });
    }

    /** Rimedio di emergenza (ADR 0035, sezione 6): l'utente diventa titolare del ruolo di sistema. */
    public boolean emergencyOwner(UUID tenantId, String userId, AmministratorePiattaforma admin) {
        asPlatform(() -> requireTenant(tenantId));
        return ContestoWorker.callAs(WORKER, () -> ruoliAzienda(tenantId, admin).rimedioTitolare(userId));
    }

    /**
     * Scritture sui ruoli di un'azienda con origine {@code platform_admin} (fissa) e registro di piattaforma
     * nella stessa transazione. Senza amministratore è solo per le letture.
     */
    private GestioneRuoliService.Piattaforma ruoliAzienda(UUID tenantId, AmministratorePiattaforma admin) {
        return gestioneRuoli.perPiattaforma(tenantId, admin == null ? "platform" : admin.id(),
                admin == null ? null : (azione, dettagli) -> {
                    Map<String, Object> d = new LinkedHashMap<>(dettagli);
                    Object ruolo = d.remove("role");
                    if (ruolo != null) {
                        d.put("name", ruolo);
                    }
                    audit(tenantId, admin, azione.equals("role.create") || azione.equals("role.update")
                            ? "role.save" : azione, d);
                });
    }

    private static void requireShortName(String name) {
        if (!NOME_BREVE.matcher(name).matches()) {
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

    /**
     * Riattivazione dopo una sospensione (voce 1.5b): il ritardo per la sospensione automatica si conta di nuovo da
     * qui, così l'azienda non torna sospesa al processo successivo. La riattivazione resta sempre manuale.
     */
    private void registraRiattivazione(UUID id) {
        jdbc.update("""
                INSERT INTO tenant_billing_state (tenant_id, auto_suspend_days, reactivated_at) VALUES (?, ?, ?)
                ON CONFLICT (tenant_id) DO UPDATE SET reactivated_at = EXCLUDED.reactivated_at
                """, id, EconomiaService.SOGLIA_SOSPENSIONE_PREDEFINITA, Timestamp.from(clock.instant()));
    }

    /**
     * Sospensione automatica per mancato pagamento (voce 1.5b): la stessa operazione della sospensione manuale, con
     * autore «sistema» nel registro. Da chiamare dentro {@link #asPlatform}; {@code false} se l'azienda non è attiva.
     * Prima serve {@link #bloccaAzienda}; dopo la transazione, {@link #dimenticaAccesso}.
     */
    boolean sospendiPerPagamento(UUID id, Map<String, Object> details) {
        Tenant tenant = requireTenant(id);
        if (tenant.getStatus() != StatoTenant.ACTIVE) {
            return false;
        }
        Map<String, Object> all = new LinkedHashMap<>();
        all.put("status", Map.of("from", code(StatoTenant.ACTIVE), "to", code(StatoTenant.SUSPENDED)));
        all.putAll(details);
        tenant.setStatus(StatoTenant.SUSPENDED);
        tenants.saveAndFlush(tenant);
        audit(id, SISTEMA, "tenant.suspend", all);
        return true;
    }

    /** Autore delle operazioni del processo giornaliero nel registro. */
    static final AmministratorePiattaforma SISTEMA = new AmministratorePiattaforma(EconomiaService.SISTEMA, "sistema", null);

    /**
     * Blocca la riga dell'azienda fino alla fine della transazione e ne restituisce lo stato aggiornato: una
     * riattivazione dalla console nello stesso momento o è già confermata (e si vede) o aspetta.
     */
    String bloccaAzienda(UUID id) {
        return jdbc.query("SELECT status FROM tenants WHERE id = ? FOR UPDATE", (rs, n) -> rs.getString(1), id)
                .stream().findFirst().orElse(null);
    }

    void dimenticaAccesso(UUID id) {
        tenantAccess.evict(id);
    }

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
