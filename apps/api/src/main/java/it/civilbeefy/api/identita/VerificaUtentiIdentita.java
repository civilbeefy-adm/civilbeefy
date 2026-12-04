package it.civilbeefy.api.identita;

import java.util.UUID;

import it.civilbeefy.api.accesso.VerificaUtentiAzienda;
import it.civilbeefy.api.tenant.TenantRepository;
import org.springframework.stereotype.Component;

/** Verifica l'appartenenza di un utente all'azienda interrogando il provider di identità. */
@Component
class VerificaUtentiIdentita implements VerificaUtentiAzienda {

    private final AmministrazioneIdentita identita;
    private final TenantRepository tenants;

    VerificaUtentiIdentita(AmministrazioneIdentita identita, TenantRepository tenants) {
        this.identita = identita;
        this.tenants = tenants;
    }

    @Override
    public boolean esiste(UUID tenantId, String utente) {
        return tenants.findById(tenantId)
                .map(t -> identita.listUsers(tenantId, t.getSlug()).stream().anyMatch(u -> u.id().equals(utente)))
                .orElse(false);
    }
}
