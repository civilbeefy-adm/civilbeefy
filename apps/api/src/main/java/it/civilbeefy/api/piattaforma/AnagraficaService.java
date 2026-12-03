package it.civilbeefy.api.piattaforma;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ContattoInput;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloDto;
import it.civilbeefy.api.piattaforma.AnagraficaDtos.ProfiloInput;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Profilo fiscale e referenti delle aziende (tabelle {@code tenant_profiles} e {@code tenant_contacts},
 * visibili solo alla piattaforma). Non apre transazioni né worker: li fornisce {@link PiattaformaService},
 * che registra anche il registro delle operazioni.
 */
@Component
class AnagraficaService {

    private final JdbcTemplate jdbc;

    AnagraficaService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // --- Validazione ---------------------------------------------------------------------------

    /** Normalizza (maiuscole, spazi) e verifica formati e regole; 400 con il motivo se qualcosa non va. */
    static ProfiloInput valida(ProfiloInput p) {
        ProfiloInput n = new ProfiloInput(upper(p.vatNumber()), upper(p.taxCode()), blankToNull(p.email()),
                upper(p.sdiCode()), blankToNull(p.pec()), p.street().trim(), p.postalCode(), p.city().trim(),
                p.province().toUpperCase(Locale.ROOT), p.country().toUpperCase(Locale.ROOT), blankToNull(p.notes()));
        require(ValidatoriFiscali.partitaIvaValida(n.vatNumber()), "Partita IVA non valida");
        require(n.taxCode() == null || ValidatoriFiscali.codiceFiscaleValido(n.taxCode()), "Codice fiscale non valido");
        require(ValidatoriFiscali.emailValida(n.email()), "Email dell'azienda non valida");
        require(n.sdiCode() == null || ValidatoriFiscali.sdiValido(n.sdiCode()),
                "Codice SDI non valido: 7 caratteri tra lettere maiuscole e cifre");
        require(n.pec() == null || ValidatoriFiscali.emailValida(n.pec()), "PEC non valida");
        require(n.sdiCode() != null || n.pec() != null, "Indica almeno uno tra codice SDI e PEC");
        return n;
    }

    /** Almeno un referente, uno solo principale, email valide. */
    static List<ContattoInput> validaContatti(List<ContattoInput> contacts) {
        require(contacts != null && !contacts.isEmpty(), "Serve almeno un referente");
        require(contacts.stream().filter(ContattoInput::primary).count() == 1, "Serve un solo referente principale");
        contacts.forEach(c -> require(ValidatoriFiscali.emailValida(c.email().trim()),
                "Email del referente non valida: " + c.email()));
        return contacts;
    }

    // --- Profilo -------------------------------------------------------------------------------

    ProfiloDto profilo(UUID tenantId) {
        return jdbc.query("""
                SELECT vat_number, tax_code, email, sdi_code, pec, street, postal_code, city, province, country, notes
                FROM tenant_profiles WHERE tenant_id = ?
                """, rs -> rs.next() ? new ProfiloDto(rs.getString(1), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                rs.getString(9), rs.getString(10), rs.getString(11)) : null, tenantId);
    }

    /** Crea o sostituisce il profilo (già validato); 409 se la partita IVA è di un'altra azienda. */
    void salvaProfilo(UUID tenantId, ProfiloInput p) {
        Integer clash = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_profiles WHERE vat_number = ? AND tenant_id <> ?", Integer.class,
                p.vatNumber(), tenantId);
        if (clash != null && clash > 0) {
            throw new PiattaformaException(HttpStatus.CONFLICT, "Partita IVA già censita per un'altra azienda");
        }
        jdbc.update("""
                INSERT INTO tenant_profiles (tenant_id, vat_number, tax_code, email, sdi_code, pec, street,
                    postal_code, city, province, country, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (tenant_id) DO UPDATE SET vat_number = EXCLUDED.vat_number,
                    tax_code = EXCLUDED.tax_code, email = EXCLUDED.email, sdi_code = EXCLUDED.sdi_code,
                    pec = EXCLUDED.pec, street = EXCLUDED.street, postal_code = EXCLUDED.postal_code,
                    city = EXCLUDED.city, province = EXCLUDED.province, country = EXCLUDED.country,
                    notes = EXCLUDED.notes, updated_at = now()
                """, tenantId, p.vatNumber(), p.taxCode(), p.email(), p.sdiCode(), p.pec(), p.street(), p.postalCode(),
                p.city(), p.province(), p.country(), p.notes());
    }

    // --- Referenti -----------------------------------------------------------------------------

    List<ContattoDto> contatti(UUID tenantId) {
        return jdbc.query("""
                SELECT id, first_name, last_name, email, phone, job_role, is_primary
                FROM tenant_contacts WHERE tenant_id = ? ORDER BY is_primary DESC, last_name, first_name
                """, (rs, i) -> new ContattoDto(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getString(5), rs.getString(6), rs.getBoolean(7)), tenantId);
    }

    ContattoDto contattoPrincipale(UUID tenantId) {
        return contatti(tenantId).stream().filter(ContattoDto::primary).findFirst().orElseThrow();
    }

    /**
     * Upsert idempotente. Un referente nuovo come principale sostituisce il precedente; togliere il
     * ruolo di principale all'unico principale senza indicarne un altro è un conflitto.
     */
    void salvaContatto(UUID tenantId, UUID id, ContattoInput c) {
        require(ValidatoriFiscali.emailValida(c.email().trim()), "Email del referente non valida");
        Integer elsewhere = jdbc.queryForObject(
                "SELECT count(*) FROM tenant_contacts WHERE id = ? AND tenant_id <> ?", Integer.class, id, tenantId);
        if (elsewhere != null && elsewhere > 0) {
            throw new PiattaformaException(HttpStatus.CONFLICT, "Identificativo del referente già usato");
        }
        boolean wasPrimary = Boolean.TRUE.equals(jdbc.query(
                "SELECT is_primary FROM tenant_contacts WHERE id = ? AND tenant_id = ?",
                rs -> rs.next() ? rs.getBoolean(1) : null, id, tenantId));
        if (wasPrimary && !c.primary()) {
            throw new PiattaformaException(HttpStatus.CONFLICT,
                    "È il referente principale: indica prima un altro referente come principale");
        }
        if (c.primary()) {
            jdbc.update("UPDATE tenant_contacts SET is_primary = false, updated_at = now() "
                    + "WHERE tenant_id = ? AND is_primary AND id <> ?", tenantId, id);
        }
        jdbc.update("""
                INSERT INTO tenant_contacts (id, tenant_id, first_name, last_name, email, phone, job_role, is_primary)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name,
                    email = EXCLUDED.email, phone = EXCLUDED.phone, job_role = EXCLUDED.job_role,
                    is_primary = EXCLUDED.is_primary, updated_at = now()
                WHERE tenant_contacts.tenant_id = EXCLUDED.tenant_id
                """, id, tenantId, c.firstName().trim(), c.lastName().trim(), c.email().trim(),
                blankToNull(c.phone()), blankToNull(c.jobRole()), c.primary());
    }

    /**
     * Elimina il referente. Mai l'ultimo; se è il principale serve {@code newPrimary}, un altro referente
     * dell'azienda. Idempotente: un referente già eliminato non è un errore. Restituisce {@code true} se ha eliminato.
     */
    boolean eliminaContatto(UUID tenantId, UUID id, UUID newPrimary) {
        List<ContattoDto> all = contatti(tenantId);
        ContattoDto target = all.stream().filter(c -> c.id().equals(id)).findFirst().orElse(null);
        if (target == null) {
            return false;
        }
        if (all.size() == 1) {
            throw new PiattaformaException(HttpStatus.CONFLICT, "Non si può eliminare l'ultimo referente");
        }
        if (target.primary()) {
            if (newPrimary == null || newPrimary.equals(id) || all.stream().noneMatch(c -> c.id().equals(newPrimary))) {
                throw new PiattaformaException(HttpStatus.CONFLICT,
                        "È il referente principale: indica un altro referente come principale");
            }
            jdbc.update("DELETE FROM tenant_contacts WHERE id = ? AND tenant_id = ?", id, tenantId);
            jdbc.update("UPDATE tenant_contacts SET is_primary = true, updated_at = now() WHERE id = ? AND tenant_id = ?",
                    newPrimary, tenantId);
            return true;
        }
        jdbc.update("DELETE FROM tenant_contacts WHERE id = ? AND tenant_id = ?", id, tenantId);
        return true;
    }

    // --- Dettagli ------------------------------------------------------------------------------

    private static void require(boolean ok, String message) {
        if (!ok) {
            throw new PiattaformaException(HttpStatus.BAD_REQUEST, message);
        }
    }

    private static String upper(String s) {
        String t = blankToNull(s);
        return t == null ? null : t.toUpperCase(Locale.ROOT).replace(" ", "");
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
