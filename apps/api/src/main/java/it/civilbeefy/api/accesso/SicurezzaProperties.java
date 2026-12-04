package it.civilbeefy.api.accesso;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param rolesClaim         nome del claim JWT con l'elenco dei ruoli (claim neutro rispetto al provider)
 * @param sorgentePermessi   da dove arrivano i permessi: {@code claim} o {@code ibrido} (ADR 0035, voce 2.3)
 */
@ConfigurationProperties("civil-beefy.security")
public record SicurezzaProperties(@DefaultValue("roles") String rolesClaim,
        @DefaultValue("ibrido") SorgentePermessi sorgentePermessi) {
}
