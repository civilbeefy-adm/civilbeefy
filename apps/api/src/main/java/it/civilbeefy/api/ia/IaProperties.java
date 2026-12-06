package it.civilbeefy.api.ia;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param provider provider da usare ("none" = {@link ProviderIaNullo}, "gemini" = {@link ProviderIaGemini})
 * @param apiKey   chiave del provider, solo da variabile d'ambiente AI_API_KEY
 * @param model    modello del provider (es. gemini-2.5-flash), da variabile d'ambiente AI_MODEL
 */
@ConfigurationProperties("civil-beefy.ai")
public record IaProperties(@DefaultValue("none") String provider, String apiKey,
                           @DefaultValue("gemini-2.5-flash") String model) {

    @Override
    public String toString() {
        // Non stampare mai la chiave nei log.
        return "IaProperties[provider=" + provider + ", model=" + model + ", apiKey="
                + (apiKey == null || apiKey.isBlank() ? "<vuota>" : "***") + "]";
    }
}
