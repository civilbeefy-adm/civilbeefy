package it.civilbeefy.api.fornitori;

import java.util.List;

import it.civilbeefy.api.accesso.ContributoCatalogo;
import it.civilbeefy.api.accesso.DefinizionePermesso;
import it.civilbeefy.api.accesso.LivelloPermesso;
import org.springframework.stereotype.Component;

/**
 * Permessi dei Fornitori oltre alle voci di menu (ADR 0035): {@code quote-requests:manage} è l'ufficio
 * approvvigionamenti, che prende in carico le richieste di offerta, sceglie le aziende, registra le offerte, ordina e
 * respinge (voce 1.18b, decisione 1: Manager, Amministrativo e Proprietà).
 */
@Component
public class PermessiFornitori implements ContributoCatalogo {

    @Override
    public List<DefinizionePermesso> permessi() {
        return List.of(DefinizionePermesso.di(RichiestaOffertaService.GESTISCE, "fornitori", LivelloPermesso.APPROVE,
                "Lavorare le richieste di offerta: aziende, offerte, ordine")
                .implicando(RichiestaOffertaService.VIEW).conAmbito());
    }
}
