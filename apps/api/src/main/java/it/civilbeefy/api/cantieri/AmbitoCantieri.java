package it.civilbeefy.api.cantieri;

import java.util.HashSet;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitoDati;
import it.civilbeefy.api.accesso.AmbitoDatiNucleo;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.stereotype.Component;

/**
 * Ambito dei cantieri (ADR 0035, sezione 7): chi ha un ruolo con ambito «tutti» vede tutti i cantieri
 * dell'azienda; con soli ruoli «assegnati» vede i cantieri di cui è il responsabile ({@code manager_id}) e quello su
 * cui è impegnata la sua scheda in Maestranze ({@code workers.site_id} della persona collegata all'utente): così il
 * capocantiere vede i cantieri a cui è nominato, caposquadra e operaio il cantiere dove lavorano.
 */
@Component
public class AmbitoCantieri implements AmbitoDati {

    public static final String TIPO = "cantiere";

    private final AmbitoDatiNucleo nucleo;
    private final CantiereRepository repository;

    public AmbitoCantieri(AmbitoDatiNucleo nucleo, CantiereRepository repository) {
        this.nucleo = nucleo;
        this.repository = repository;
    }

    @Override
    public boolean gestisce(String tipo) {
        return TIPO.equals(tipo);
    }

    @Override
    public AmbitoRisorse risorseVisibili(UUID tenantId, String utente, String tipo) {
        AmbitoRisorse base = nucleo.risorseVisibili(tenantId, utente, tipo);
        if (base instanceof AmbitoRisorse.Tutte) {
            return base;
        }
        return new AmbitoRisorse.Insieme(new HashSet<>(
                ContestoTenant.callAs(tenantId, () -> repository.idAssegnati(tenantId, utente))));
    }
}
