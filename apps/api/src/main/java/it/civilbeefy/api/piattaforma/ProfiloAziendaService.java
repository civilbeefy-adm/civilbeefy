package it.civilbeefy.api.piattaforma;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.allegati.AllegatiProperties;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.CampoModificato;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.LoghiDto;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.ProfiloAziendaDto;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.RichiestaCaricamentoLogo;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.UrlCaricamentoLogo;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

/**
 * Anagrafica dell'azienda vista dall'azienda stessa (ruolo Proprietà, permesso {@code company:manage}). Lavora con il
 * tenant del chiamante: la RLS (V20) mostra e aggiorna solo la sua riga di {@code tenant_profiles}. Ogni modifica
 * effettiva scrive un avviso in {@code platform_notifications}, che la console mostra con i campi cambiati.
 *
 * <p>I due loghi (voce 1.15b) stanno nell'archivio S3 degli allegati: il browser li carica con un URL firmato
 * (i byte non passano dall'API, ADR 0016) e poi conferma la chiave, che finisce in {@code tenant_profiles}.
 */
@Service
public class ProfiloAziendaService {

    static final String TIPO_MODIFICA = "profile.updated-by-owner";

    /** Formati ammessi per i loghi: niente SVG, che aperto da solo potrebbe eseguire script. */
    static final List<String> FORMATI_LOGO = List.of("image/png", "image/jpeg", "image/webp");
    static final long DIMENSIONE_MASSIMA_LOGO = 2L * 1024 * 1024;

    /** I due loghi: nome nel percorso dell'API, colonna di {@code tenant_profiles}, campo dell'avviso alla console. */
    public enum TipoLogo {
        VERTICAL("logo_vertical_key", "logoVertical"),
        HORIZONTAL("logo_horizontal_key", "logoHorizontal");

        private final String colonna;
        private final String campo;

        TipoLogo(String colonna, String campo) {
            this.colonna = colonna;
            this.campo = campo;
        }

        /** {@code vertical} o {@code horizontal}; altro → 404. */
        public static TipoLogo daPercorso(String valore) {
            for (TipoLogo t : values()) {
                if (t.name().equalsIgnoreCase(valore)) {
                    return t;
                }
            }
            throw new PiattaformaException(HttpStatus.NOT_FOUND, "Logo sconosciuto: " + valore);
        }

        String percorso() {
            return name().toLowerCase(Locale.ROOT);
        }
    }

    private final JdbcTemplate jdbc;
    private final TenantRepository tenants;
    private final AnagraficaService anagrafica;
    private final ObjectMapper json;
    private final S3Presigner presigner;
    private final AllegatiProperties archivio;

    ProfiloAziendaService(JdbcTemplate jdbc, TenantRepository tenants, AnagraficaService anagrafica, ObjectMapper json,
                          S3Presigner presigner, AllegatiProperties archivio) {
        this.jdbc = jdbc;
        this.tenants = tenants;
        this.anagrafica = anagrafica;
        this.json = json;
        this.presigner = presigner;
        this.archivio = archivio;
    }

    @Transactional(readOnly = true)
    public ProfiloAziendaDto get() {
        UUID tenantId = ContestoTenant.require();
        return new ProfiloAziendaDto(nome(tenantId), profilo(tenantId), loghi(tenantId));
    }

    /**
     * URL firmato per caricare un logo nell'archivio, con una chiave nuova a ogni richiesta: il logo in uso cambia
     * solo con {@link #confermaLogo}. Tipo e dimensione si validano qui e sono firmati nell'URL.
     */
    public UrlCaricamentoLogo urlCaricamentoLogo(TipoLogo tipo, RichiestaCaricamentoLogo richiesta) {
        UUID tenantId = ContestoTenant.require();
        String mime = richiesta.mimeType().trim().toLowerCase(Locale.ROOT);
        if (!FORMATI_LOGO.contains(mime)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Formato del logo non ammesso: usa PNG, JPEG o WebP");
        }
        if (richiesta.sizeBytes() > DIMENSIONE_MASSIMA_LOGO) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Logo troppo grande: il massimo è 2 MB");
        }
        String chiave = prefissoLogo(tenantId, tipo) + UUID.randomUUID();
        PresignedPutObjectRequest firmato = presigner.presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(archivio.presignedUrlDuration())
                .putObjectRequest(PutObjectRequest.builder()
                        .bucket(archivio.s3().bucket())
                        .key(chiave)
                        .contentType(mime)
                        .contentLength(richiesta.sizeBytes())
                        .build())
                .build());
        return new UrlCaricamentoLogo(chiave, firmato.url().toString(), firmato.expiration());
    }

    /** Rende in uso il logo appena caricato (o lo toglie con {@code chiave} null) e avvisa la console. */
    @Transactional
    public ProfiloAziendaDto confermaLogo(TipoLogo tipo, String chiave, String userId, String userName) {
        UUID tenantId = ContestoTenant.require();
        if (chiave != null && !chiaveDelLogo(tenantId, tipo, chiave)) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, "Chiave del logo non valida");
        }
        String prima = jdbc.query("SELECT " + tipo.colonna + " FROM tenant_profiles WHERE tenant_id = ?",
                rs -> rs.next() ? rs.getString(1) : null, tenantId);
        int updated = jdbc.update("UPDATE tenant_profiles SET " + tipo.colonna + " = ?, updated_at = now() "
                + "WHERE tenant_id = ?", chiave, tenantId);
        if (updated == 0) {
            throw new PiattaformaException(HttpStatus.NOT_FOUND, "Anagrafica dell'azienda non ancora compilata");
        }
        if (!Objects.equals(prima, chiave)) {
            avvisaLaConsole(tenantId, userId, userName, List.of(new CampoModificato(tipo.campo,
                    prima == null ? null : "logo precedente", chiave == null ? null : "nuovo logo")));
        }
        return get();
    }

    private LoghiDto loghi(UUID tenantId) {
        return jdbc.query("SELECT logo_vertical_key, logo_horizontal_key FROM tenant_profiles WHERE tenant_id = ?",
                rs -> rs.next() ? new LoghiDto(urlScarico(rs.getString(1)), urlScarico(rs.getString(2)))
                        : new LoghiDto(null, null), tenantId);
    }

    private String urlScarico(String chiave) {
        if (chiave == null) {
            return null;
        }
        return presigner.presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(archivio.presignedUrlDuration())
                .getObjectRequest(GetObjectRequest.builder().bucket(archivio.s3().bucket()).key(chiave).build())
                .build()).url().toString();
    }

    /** Struttura della chiave (ADR 0016 punto 5): il tenant è il primo segmento, poi il tipo di logo e un UUID. */
    private static String prefissoLogo(UUID tenantId, TipoLogo tipo) {
        return tenantId + "/azienda/logo-" + tipo.percorso() + "/";
    }

    private static boolean chiaveDelLogo(UUID tenantId, TipoLogo tipo, String chiave) {
        String prefisso = prefissoLogo(tenantId, tipo);
        if (!chiave.startsWith(prefisso)) {
            return false;
        }
        try {
            UUID.fromString(chiave.substring(prefisso.length()));
            return true;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @Transactional
    public ProfiloAziendaDto update(ProfiloInput input, String userId, String userName) {
        UUID tenantId = ContestoTenant.require();
        ProfiloInput p = AnagraficaService.valida(input);
        ProfiloDto before = profilo(tenantId);
        int updated;
        try {
            updated = jdbc.update("""
                    UPDATE tenant_profiles SET vat_number = ?, tax_code = ?, email = ?, sdi_code = ?, pec = ?,
                        street = ?, postal_code = ?, city = ?, province = ?, country = ?, notes = ?, updated_at = now()
                    WHERE tenant_id = ?
                    """, p.vatNumber(), p.taxCode(), p.email(), p.sdiCode(), p.pec(), p.street(), p.postalCode(),
                    p.city(), p.province(), p.country(), p.notes(), tenantId);
        } catch (DuplicateKeyException e) {
            throw new PiattaformaException(HttpStatus.CONFLICT, "Partita IVA già censita per un'altra azienda");
        }
        if (updated == 0) {
            throw new PiattaformaException(HttpStatus.NOT_FOUND, "Anagrafica dell'azienda non ancora compilata");
        }
        ProfiloDto after = profilo(tenantId);
        List<CampoModificato> changes = differenze(before, after);
        if (!changes.isEmpty()) {
            avvisaLaConsole(tenantId, userId, userName, changes);
        }
        return new ProfiloAziendaDto(nome(tenantId), after, loghi(tenantId));
    }

    private ProfiloDto profilo(UUID tenantId) {
        return anagrafica.profilo(tenantId);
    }

    private String nome(UUID tenantId) {
        return tenants.findById(tenantId).orElseThrow(PiattaformaException::tenantNotFound).getName();
    }

    private List<CampoModificato> differenze(ProfiloDto before, ProfiloDto after) {
        Map<String, Object> was = json.convertValue(before, new TypeReference<LinkedHashMap<String, Object>>() {
        });
        Map<String, Object> now = json.convertValue(after, new TypeReference<LinkedHashMap<String, Object>>() {
        });
        List<CampoModificato> changes = new ArrayList<>();
        now.forEach((field, value) -> {
            if (!Objects.equals(was.get(field), value)) {
                changes.add(new CampoModificato(field, text(was.get(field)), text(value)));
            }
        });
        return changes;
    }

    private void avvisaLaConsole(UUID tenantId, String userId, String userName, List<CampoModificato> changes) {
        try {
            jdbc.update("""
                    INSERT INTO platform_notifications (id, tenant_id, type, actor_id, actor_name, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, TIPO_MODIFICA, userId, userName,
                    json.writeValueAsString(Map.of("changes", changes)));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }
}
