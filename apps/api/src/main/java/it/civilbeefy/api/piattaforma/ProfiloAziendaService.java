package it.civilbeefy.api.piattaforma;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.CampoModificato;
import it.civilbeefy.api.piattaforma.ProfiloAziendaDtos.ProfiloAziendaDto;
import it.civilbeefy.api.tenant.ContestoTenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Anagrafica dell'azienda vista dall'azienda stessa (ruolo Proprietà, permesso {@code company:manage}). Lavora con il
 * tenant del chiamante: la RLS (V20) mostra e aggiorna solo la sua riga di {@code tenant_profiles}. Ogni modifica
 * effettiva scrive un avviso in {@code platform_notifications}, che la console mostra con i campi cambiati.
 */
@Service
public class ProfiloAziendaService {

    static final String TIPO_MODIFICA = "profile.updated-by-owner";
    /** Azione nel registro delle operazioni della console (V21). */
    static final String AZIONE_REGISTRO = "profile.update-by-owner";

    private final JdbcTemplate jdbc;
    private final TenantRepository tenants;
    private final AnagraficaService anagrafica;
    private final ObjectMapper json;

    ProfiloAziendaService(JdbcTemplate jdbc, TenantRepository tenants, AnagraficaService anagrafica, ObjectMapper json) {
        this.jdbc = jdbc;
        this.tenants = tenants;
        this.anagrafica = anagrafica;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public ProfiloAziendaDto get() {
        UUID tenantId = ContestoTenant.require();
        return new ProfiloAziendaDto(nome(tenantId), profilo(tenantId));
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
        return new ProfiloAziendaDto(nome(tenantId), after);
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
            String dettagli = json.writeValueAsString(Map.of("changes", changes));
            // Registro della console: chi, cosa, valore vecchio e nuovo.
            jdbc.update("""
                    INSERT INTO platform_audit (id, tenant_id, actor_id, actor_name, action, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, userId, userName, AZIONE_REGISTRO, dettagli);
            jdbc.update("""
                    INSERT INTO platform_notifications (id, tenant_id, type, actor_id, actor_name, details)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID(), tenantId, TIPO_MODIFICA, userId, userName,
                    dettagli);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }
}
