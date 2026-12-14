package it.civilbeefy.api.piattaforma;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Console di amministrazione della piattaforma (ADR 0010).
 *
 * @param jwt         emittente dei token degli amministratori (realm separato, es. "piattaforma")
 * @param alertEmails destinatari del riepilogo giornaliero dei pagamenti (voce 1.5b, ADR 0058); vuoto = nessuna email
 */
@ConfigurationProperties("civil-beefy.platform")
public record PiattaformaProperties(@DefaultValue Jwt jwt, @DefaultValue List<String> alertEmails) {

    /**
     * @param issuerUri issuer pubblico del realm degli amministratori; vuoto = console disattivata (401)
     * @param jwkSetUri chiavi di firma lette dalla rete interna (facoltativo; altrimenti dall'issuer)
     * @param audience  audience richiesta nel token
     * @param adminRole ruolo del realm che concede l'accesso alla console
     */
    public record Jwt(String issuerUri, String jwkSetUri,
                      @DefaultValue("civil-beefy-platform") String audience,
                      @DefaultValue("platform-admin") String adminRole) {
    }
}
