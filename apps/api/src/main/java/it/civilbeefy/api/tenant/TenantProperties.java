package it.civilbeefy.api.tenant;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param tenantClaim nome del claim JWT con l'id (UUID) del tenant
 */
@ConfigurationProperties("civil-beefy.tenancy")
public record TenantProperties(@DefaultValue("tenant_id") String tenantClaim) {
}
