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
 * Converte il claim dei ruoli del JWT in autorità Spring: {@code ROLE_<ruolo>} per ogni ruolo noto più
 * il codice di ogni permesso concesso, sia dai ruoli noti sia da ogni codice del claim che sia un
 * {@link Permesso} valido. Questi ultimi arrivano dai ruoli personalizzati di un'azienda (ADR 0025):
 * Keycloak espande il ruolo composito nei ruoli-permesso, che hanno lo stesso codice dei {@code Permesso}.
 * I ruoli personalizzati non danno mai {@code ROLE_*}.
 *
 * <p>Con la sorgente {@code db} (ADR 0035, voce 2.9) il claim non concede nulla: permessi e {@code ROLE_*}
 * vengono dai ruoli dell'azienda nel database ({@link PermessiDaDatabase}); se la lettura fallisce
 * l'utente resta senza autorità (fail-closed) e la richiesta riceve 503 da {@link PermessiNonDisponibiliFilter}.
 */
public class RuoloAutoritaConverter implements Converter<Jwt, Collection<GrantedAuthority>> {

    public static final String ROLE_PREFIX = "ROLE_";

    private final String rolesClaim;
    private final ConfrontoPermessi confronto;
    private final SorgentePermessi sorgente;
    private final PermessiDaDatabase database;

    /** Profilo di un utente: codici dei ruoli e dei permessi, dalla sorgente configurata. */
    public record Profilo(List<String> ruoli, List<String> permessi) {
    }

    private static final Logger log = LoggerFactory.getLogger(RuoloAutoritaConverter.class);

    public RuoloAutoritaConverter(String rolesClaim) {
        this(rolesClaim, null);
    }

    /** Con {@code confronto} (modalità ibrido, ADR 0035) conta le differenze tra token e database. */
    public RuoloAutoritaConverter(String rolesClaim, ConfrontoPermessi confronto) {
        this(rolesClaim, confronto, SorgentePermessi.IBRIDO, null);
    }

    public RuoloAutoritaConverter(String rolesClaim, ConfrontoPermessi confronto, SorgentePermessi sorgente,
            PermessiDaDatabase database) {
        this.rolesClaim = rolesClaim;
        this.confronto = confronto;
        this.sorgente = sorgente;
        this.database = database;
    }

    @Override
    public Collection<GrantedAuthority> convert(Jwt jwt) {
        if (sorgente == SorgentePermessi.DB) {
            return autoritaDaDatabase(jwt);
        }
        Set<GrantedAuthority> authorities = new LinkedHashSet<>();
        Set<String> codici = new LinkedHashSet<>();
        for (Ruolo role : roles(jwt)) {
            authorities.add(new SimpleGrantedAuthority(ROLE_PREFIX + role.code()));
            role.vociDiMenu().forEach(voce -> {
                authorities.add(new SimpleGrantedAuthority(voce));
                codici.add(voce);
            });
        }
        permissions(jwt).forEach(p -> {
            authorities.add(new SimpleGrantedAuthority(p.code()));
            codici.add(p.code());
        });
        vociDalClaim(jwt).forEach(voce -> {
            authorities.add(new SimpleGrantedAuthority(voce));
            codici.add(voce);
        });
        if (confronto != null) {
            confronto.confronta(jwt, codici);
        }
        return authorities;
    }

    private Collection<GrantedAuthority> autoritaDaDatabase(Jwt jwt) {
        Set<GrantedAuthority> authorities = new LinkedHashSet<>();
        try {
            Profilo profilo = profiloDaDatabase(jwt);
            profilo.ruoli().forEach(codice -> Ruolo.fromCode(codice)
                    .ifPresent(r -> authorities.add(new SimpleGrantedAuthority(ROLE_PREFIX + r.code()))));
            profilo.permessi().forEach(codice -> authorities.add(new SimpleGrantedAuthority(codice)));
        } catch (PermessiNonDisponibiliException e) {
            // Fail-closed: autenticato ma senza permessi (gli endpoint rispondono 403), mai valori scaduti.
            log.warn("Permessi non leggibili dal database: l'utente non ottiene autorità ({})",
                    e.getCause() == null ? e.getMessage() : e.getCause().getClass().getSimpleName());
            PermessiNonDisponibiliFilter.segna();
            return Set.of();
        }
        return authorities;
    }

    private Profilo profiloDaDatabase(Jwt jwt) {
        if (database == null) {
            throw new PermessiNonDisponibiliException(new IllegalStateException("lettura dei permessi non configurata"));
        }
        var letto = database.leggi(jwt);
        return new Profilo(letto.ruoli().stream().sorted().toList(), letto.permessi().stream().sorted().toList());
    }

    /**
     * Ruoli e permessi dell'utente dalla sorgente configurata (per {@code /api/me} e la rubrica). Con
     * {@code db} lancia {@link PermessiNonDisponibiliException} se la lettura fallisce.
     */
    public Profilo profilo(Jwt jwt) {
        if (sorgente == SorgentePermessi.DB) {
            return profiloDaDatabase(jwt);
        }
        Set<String> permessi = new java.util.TreeSet<>(permissions(jwt).stream().map(Permesso::code).toList());
        roles(jwt).forEach(ruolo -> permessi.addAll(ruolo.vociDiMenu()));
        permessi.addAll(vociDalClaim(jwt));
        return new Profilo(roles(jwt).stream().sorted().map(Ruolo::code).toList(), List.copyOf(permessi));
    }

    /** Permessi dell'utente: quelli dei ruoli noti più i codici-permesso presenti nel claim (ruoli personalizzati). */
    public Set<Permesso> permissions(Jwt jwt) {
        Set<Permesso> permissions = new LinkedHashSet<>();
        roles(jwt).forEach(role -> permissions.addAll(role.permissions()));
        List<String> codes = jwt.getClaimAsStringList(rolesClaim);
        if (codes != null) {
            codes.forEach(code -> Permesso.fromCode(code).ifPresent(permissions::add));
        }
        return permissions;
    }

    /** Permessi delle voci di menu ({@link VociMenu}) presenti come codici nel claim, oltre a quelli dei ruoli base. */
    private Set<String> vociDalClaim(Jwt jwt) {
        List<String> codes = jwt.getClaimAsStringList(rolesClaim);
        Set<String> voci = new LinkedHashSet<>();
        if (codes != null) {
            Set<String> ammesse = VociMenu.tutti();
            codes.stream().filter(ammesse::contains).forEach(voci::add);
        }
        return voci;
    }

    /** Ruoli applicativi presenti nel token. */
    public Set<Ruolo> roles(Jwt jwt) {
        List<String> codes = jwt.getClaimAsStringList(rolesClaim);
        Set<Ruolo> roles = new LinkedHashSet<>();
        if (codes != null) {
            codes.forEach(code -> Ruolo.fromCode(code).ifPresent(roles::add));
        }
        return roles;
    }
}
