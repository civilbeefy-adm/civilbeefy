package it.civilbeefy.api.attrezzature;

import java.util.List;

import it.civilbeefy.api.accesso.ContributoCatalogo;
import it.civilbeefy.api.accesso.DefinizionePermesso;
import it.civilbeefy.api.accesso.LivelloPermesso;
import org.springframework.stereotype.Component;

/**
 * Permessi delle Attrezzature oltre alle voci di menu (ADR 0035): {@code fuel:price} inserisce il prezzo al litro dei
 * carichi di gasolio, che entra nei costi del cantiere (voce 1.16d, Amministrativo e Manager); {@code fuel:correct}
 * corregge o cancella un carico che ha già il prezzo senza poterlo inserire (Capocantiere, risposta di Alex del
 * 15/12/2026); {@code equipment-hours:approve} conferma o corregge le ore dei mezzi scritte dal caposquadra, che
 * contano solo dopo (voce 1.16g, Capocantiere, Manager e Proprietà).
 */
@Component
public class PermessiAttrezzature implements ContributoCatalogo {

    @Override
    public List<DefinizionePermesso> permessi() {
        return List.of(DefinizionePermesso.di(GasolioService.PREZZI, "attrezzature", LivelloPermesso.APPROVE,
                "Inserire il prezzo del gasolio caricato nelle cisterne").implicando("attrezzature-gasolio:view")
                .conAmbito(),
                DefinizionePermesso.di(GasolioService.CORREGGE, "attrezzature", LivelloPermesso.APPROVE,
                        "Correggere o cancellare i carichi di gasolio che hanno già il prezzo")
                        .implicando("attrezzature-gasolio:view", "attrezzature-gasolio:edit").conAmbito(),
                DefinizionePermesso.di(OraMacchinaService.APPROVA, "attrezzature", LivelloPermesso.APPROVE,
                        "Confermare o correggere le ore dei mezzi scritte dal caposquadra")
                        .implicando("attrezzature-ore:view", "attrezzature-ore:edit").conAmbito());
    }
}
