package it.civilbeefy.api;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

import java.util.List;
import java.util.UUID;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;

import it.civilbeefy.api.accesso.Permesso;
import it.civilbeefy.api.accesso.VociMenu;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;

/**
 * JWT di test con tenant e «ruoli», convertiti in autorità da una mappa di test (in produzione i permessi si
 * leggono dal database, non dal token, ADR 0035): {@code admin} ha tutto il catalogo, {@code operator} e
 * {@code viewer} un sottoinsieme; ogni altro codice del claim che sia un permesso o una voce di menu lo concede
 * direttamente. Così i test degli endpoint scelgono i permessi dell'utente senza popolare i ruoli nel database.
 */
public final class JwtDiTest {

    /** Permessi dichiarati dai moduli con un proprio {@code ContributoCatalogo} (oltre a {@code Permesso} e menu). */
    private static final Set<String> PERMESSI_DEI_MODULI = Set.of("accounting:approve", "fuel:price", "fuel:correct",
            "equipment-hours:approve", "quote-requests:manage");

    private static final Converter<Jwt, Collection<GrantedAuthority>> CONVERTER = jwt -> {
        Set<GrantedAuthority> autorita = new LinkedHashSet<>();
        for (String codice : jwt.getClaimAsStringList("roles")) {
            Set<String> concessi = switch (codice) {
                case "admin" -> {
                    Set<String> tutti = new LinkedHashSet<>(VociMenu.tutti());
                    for (Permesso p : Permesso.values()) {
                        tutti.add(p.code());
                    }
                    tutti.addAll(PERMESSI_DEI_MODULI);
                    yield tutti;
                }
                case "operator" -> {
                    Set<String> voci = new LinkedHashSet<>(VociMenu.modifica(VociMenu.Area.LAVORO));
                    voci.addAll(VociMenu.consultazione(VociMenu.Area.CANTIERE, VociMenu.Area.LAVORO));
                    voci.addAll(Set.of(Permesso.ASSISTANT_USE.code(), Permesso.ATTACHMENTS_READ.code(),
                            Permesso.ATTACHMENTS_WRITE.code()));
                    yield voci;
                }
                case "viewer" -> Set.of(Permesso.ATTACHMENTS_READ.code());
                default -> Permesso.fromCode(codice).isPresent() || VociMenu.tutti().contains(codice)
                        || PERMESSI_DEI_MODULI.contains(codice)
                        ? Set.of(codice) : Set.of();
            };
            concessi.forEach(c -> autorita.add(new SimpleGrantedAuthority(c)));
        }
        return autorita;
    };

    private JwtDiTest() {
    }

    public static JwtRequestPostProcessor user(UUID tenant, String... roles) {
        return build(tenant, "user-" + String.join("-", roles), "mario.rossi", "Mario Rossi", "mario.rossi@example.com", roles);
    }

    /** Utente con identità esplicita (sub, nome, email). */
    public static JwtRequestPostProcessor person(UUID tenant, String subject, String name, String email,
                                                 String... roles) {
        return build(tenant, subject, subject, name, email, roles);
    }

    private static JwtRequestPostProcessor build(UUID tenant, String subject, String username, String name,
                                                 String email, String... roles) {
        return jwt()
                .jwt(j -> j.subject(subject)
                        .claim("preferred_username", username)
                        .claim("name", name)
                        .claim("email", email)
                        .claim("tenant_id", tenant.toString())
                        .claim("roles", List.of(roles)))
                .authorities(CONVERTER);
    }
}
