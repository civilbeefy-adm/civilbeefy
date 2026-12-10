package it.civilbeefy.api.accesso;

import java.util.Arrays;
import java.util.List;

import it.civilbeefy.api.licenze.Funzionalita;
import org.springframework.stereotype.Component;

/**
 * Permessi del nucleo (assistente, notifiche, utenti, allegati): il contributo del catalogo
 * per i valori di {@link Permesso}. Lo {@code switch} è esaustivo: un valore nuovo dell'enum senza
 * definizione non compila.
 */
@Component
class PermessiNucleo implements ContributoCatalogo {

    @Override
    public List<DefinizionePermesso> permessi() {
        return Arrays.stream(Permesso.values()).map(PermessiNucleo::definizione).toList();
    }

    private static DefinizionePermesso definizione(Permesso permesso) {
        String codice = permesso.code();
        return switch (permesso) {
            case ASSISTANT_USE -> DefinizionePermesso.di(codice, "assistente", LivelloPermesso.EDIT,
                    "Usare l'assistente").richiedendoFunzionalita(Funzionalita.AI_ASSISTANT);
            case NOTIFICATIONS_SEND -> DefinizionePermesso.di(codice, "notifiche", LivelloPermesso.EDIT,
                    "Inviare comunicazioni ai dipendenti");
            case USERS_MANAGE -> DefinizionePermesso.di(codice, "utenti", LivelloPermesso.MANAGE,
                    "Gestire gli utenti dell'azienda");
            case ATTACHMENTS_READ -> DefinizionePermesso.di(codice, "allegati", LivelloPermesso.VIEW,
                    "Consultare gli allegati");
            case ATTACHMENTS_WRITE -> DefinizionePermesso.di(codice, "allegati", LivelloPermesso.EDIT,
                    "Caricare e modificare gli allegati").implicando(Permesso.ATTACHMENTS_READ.code());
            case ROLES_MANAGE -> DefinizionePermesso.di(codice, "utenti", LivelloPermesso.MANAGE,
                    "Gestire i ruoli e le assegnazioni dell'azienda");
            case COMPANY_MANAGE -> DefinizionePermesso.di(codice, "utenti", LivelloPermesso.MANAGE,
                    "Modificare i dati anagrafici dell'azienda");
        };
    }
}
