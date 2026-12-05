package it.civilbeefy.api.accesso;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Converte il token in autorità Spring: il codice di ogni permesso che i ruoli dell'azienda concedono
 * all'utente nel database ({@link PermessiDaDatabase}, ADR 0035). Il token porta solo l'identità
 * ({@code sub}, {@code tenant_id}): un eventuale claim di ruoli non concede nulla. Un utente senza ruoli
 * nel database non ha permessi; se la lettura fallisce resta senza autorità (fail-closed) e la richiesta
 * riceve 503 da {@link PermessiNonDisponibiliFilter}.
 */
public class RuoloAutoritaConverter implements Converter<Jwt, Collection<GrantedAuthority>> {

    private static final Logger log = LoggerFactory.getLogger(RuoloAutoritaConverter.class);

    private final PermessiDaDatabase database;

    /** Profilo di un utente: codici dei ruoli e dei permessi che ha nel database. */
    public record Profilo(List<String> ruoli, List<String> permessi) {
    }

    /** {@code database} è nullo nei test «a fetta» solo web, che non hanno il database: nessun permesso. */
    public RuoloAutoritaConverter(PermessiDaDatabase database) {
        this.database = database;
    }

    @Override
    public Collection<GrantedAuthority> convert(Jwt jwt) {
        Set<GrantedAuthority> authorities = new LinkedHashSet<>();
        try {
            profilo(jwt).permessi().forEach(codice -> authorities.add(new SimpleGrantedAuthority(codice)));
        } catch (PermessiNonDisponibiliException e) {
            // Fail-closed: autenticato ma senza permessi (gli endpoint rispondono 403), mai valori scaduti.
            log.warn("Permessi non leggibili dal database: l'utente non ottiene autorità ({})",
                    e.getCause() == null ? e.getMessage() : e.getCause().getClass().getSimpleName());
            PermessiNonDisponibiliFilter.segna();
            return Set.of();
        }
        return authorities;
    }

    /** Ruoli e permessi dell'utente (per {@code /api/me} e la rubrica); lancia {@link PermessiNonDisponibiliException} se la lettura fallisce. */
    public Profilo profilo(Jwt jwt) {
        if (database == null) {
            throw new PermessiNonDisponibiliException(new IllegalStateException("lettura dei permessi non configurata"));
        }
        var letto = database.leggi(jwt);
        return new Profilo(letto.ruoli().stream().sorted().toList(), letto.permessi().stream().sorted().toList());
    }
}
