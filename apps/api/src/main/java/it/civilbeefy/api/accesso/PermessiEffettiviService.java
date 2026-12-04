package it.civilbeefy.api.accesso;

import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.micrometer.core.instrument.MeterRegistry;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Permessi effettivi di un utente calcolati dai ruoli dell'azienda nel database (ADR 0035, sezione 3):
 * l'unione dei permessi dei suoi ruoli; se ha un ruolo di sistema, l'intero catalogo. I codici che non sono
 * nel catalogo si scartano e si contano.
 *
 * <p>Cache locale per {@code (azienda, utente)} con scadenza di 60 secondi: un cambio di ruoli vale al più
 * dopo un minuto. Se la lettura fallisce l'eccezione sale al chiamante e non si usa mai un valore scaduto
 * (fail-closed). In modalità {@code db} le autorizzazioni dipendono da questo servizio ({@link PermessiDaDatabase}).
 */
@Service
public class PermessiEffettiviService {

    static final Duration SCADENZA = Duration.ofSeconds(60);
    private static final long MASSIMO_VOCI = 10_000;

    /** Ruoli (codici) e permessi effettivi di un utente in un'azienda. */
    public record PermessiUtente(Set<String> ruoli, Set<String> permessi) {
        public static final PermessiUtente VUOTO = new PermessiUtente(Set.of(), Set.of());
    }

    private record Chiave(UUID tenantId, String utente) {
    }

    private final JdbcTemplate jdbc;
    private final CatalogoPermessi catalogo;
    private final MeterRegistry metriche;
    private final Cache<Chiave, PermessiUtente> cache = Caffeine.newBuilder()
            .expireAfterWrite(SCADENZA).maximumSize(MASSIMO_VOCI).build();

    public PermessiEffettiviService(JdbcTemplate jdbc, CatalogoPermessi catalogo, MeterRegistry metriche) {
        this.jdbc = jdbc;
        this.catalogo = catalogo;
        this.metriche = metriche;
    }

    /** Codici dei permessi dell'utente nell'azienda; vuoto se non ha ruoli assegnati. */
    public Set<String> permessi(UUID tenantId, String utente) {
        return profilo(tenantId, utente).permessi();
    }

    /** Codici dei ruoli e dei permessi dell'utente nell'azienda; vuoti se non ha ruoli assegnati. */
    public PermessiUtente profilo(UUID tenantId, String utente) {
        return cache.get(new Chiave(tenantId, utente), k -> calcola(k.tenantId(), k.utente()));
    }

    /** Toglie dalla cache un utente (da chiamare dopo il commit di una sua assegnazione). */
    public void espelliUtente(UUID tenantId, String utente) {
        cache.invalidate(new Chiave(tenantId, utente));
    }

    /** Toglie dalla cache tutta un'azienda (da chiamare dopo il commit della modifica di un ruolo). */
    public void espelliAzienda(UUID tenantId) {
        cache.asMap().keySet().removeIf(k -> k.tenantId().equals(tenantId));
    }

    private PermessiUtente calcola(UUID tenantId, String utente) {
        Set<String> trovati = new HashSet<>();
        Set<String> ruoli = new HashSet<>();
        boolean sistema = ContestoTenant.callAs(tenantId, () -> jdbc.query("""
                SELECT r.kind, r.code, p.permission_code
                FROM user_roles ur
                JOIN tenant_roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                LEFT JOIN tenant_role_permissions p ON p.tenant_id = r.tenant_id AND p.role_id = r.id
                WHERE ur.tenant_id = ? AND ur.user_id = ?
                """, rs -> {
            boolean trovatoSistema = false;
            while (rs.next()) {
                trovatoSistema |= "system".equals(rs.getString("kind"));
                ruoli.add(rs.getString("code"));
                String codice = rs.getString("permission_code");
                if (codice != null) {
                    trovati.add(codice);
                }
            }
            return trovatoSistema;
        }, tenantId, utente));
        if (sistema) {
            return new PermessiUtente(Set.copyOf(ruoli), catalogo.tutti().stream().map(DefinizionePermesso::codice)
                    .collect(java.util.stream.Collectors.toUnmodifiableSet()));
        }
        Set<String> validi = new HashSet<>();
        for (String codice : trovati) {
            if (catalogo.contiene(codice)) {
                validi.add(codice);
            } else {
                metriche.counter("civilbeefy.permessi.codici_sconosciuti").increment();
            }
        }
        return new PermessiUtente(Set.copyOf(ruoli), Set.copyOf(validi));
    }
}
