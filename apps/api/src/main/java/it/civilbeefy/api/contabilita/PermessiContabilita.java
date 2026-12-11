package it.civilbeefy.api.contabilita;

import java.util.List;

import it.civilbeefy.api.accesso.ContributoCatalogo;
import it.civilbeefy.api.accesso.DefinizionePermesso;
import it.civilbeefy.api.accesso.LivelloPermesso;
import org.springframework.stereotype.Component;

/**
 * Permessi della Contabilità oltre alle voci di menu (ADR 0035, ADR 0049): {@code accounting:approve} conferma e
 * sblocca i documenti sotto lucchetto (SAL dei subappaltatori, poi situazioni) e segna pagamenti e incassi.
 */
@Component
public class PermessiContabilita implements ContributoCatalogo {

    @Override
    public List<DefinizionePermesso> permessi() {
        return List.of(DefinizionePermesso.di(VerificheContabilita.APPROVE, "contabilità", LivelloPermesso.MANAGE,
                "Confermare e sbloccare SAL e situazioni, segnare pagamenti e incassi").conAmbito());
    }
}
