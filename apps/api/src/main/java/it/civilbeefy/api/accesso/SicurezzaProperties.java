package it.civilbeefy.api.accesso;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param rolesClaim nome del claim JWT con l'elenco dei ruoli (claim neutro rispetto al provider)
 */
@ConfigurationProperties("civil-beefy.security")
public record SicurezzaProperties(@DefaultValue("roles") String rolesClaim) {
}
