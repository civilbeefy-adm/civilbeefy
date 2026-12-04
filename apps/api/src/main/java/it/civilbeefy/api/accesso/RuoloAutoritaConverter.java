package it.civilbeefy.api.accesso;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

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
 */
public class RuoloAutoritaConverter implements Converter<Jwt, Collection<GrantedAuthority>> {

    public static final String ROLE_PREFIX = "ROLE_";

    private final String rolesClaim;
    private final ConfrontoPermessi confronto;

    public RuoloAutoritaConverter(String rolesClaim) {
        this(rolesClaim, null);
    }

    /** Con {@code confronto} (modalità ibrido, ADR 0035) conta le differenze tra token e database. */
    public RuoloAutoritaConverter(String rolesClaim, ConfrontoPermessi confronto) {
        this.rolesClaim = rolesClaim;
        this.confronto = confronto;
    }

    @Override
    public Collection<GrantedAuthority> convert(Jwt jwt) {
        Set<GrantedAuthority> authorities = new LinkedHashSet<>();
        for (Ruolo role : roles(jwt)) {
            authorities.add(new SimpleGrantedAuthority(ROLE_PREFIX + role.code()));
        }
        Set<String> codici = new LinkedHashSet<>();
        permissions(jwt).forEach(p -> {
            authorities.add(new SimpleGrantedAuthority(p.code()));
            codici.add(p.code());
        });
        if (confronto != null) {
            confronto.confronta(jwt, codici);
        }
        return authorities;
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
