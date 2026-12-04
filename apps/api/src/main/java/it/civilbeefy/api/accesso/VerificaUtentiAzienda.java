package it.civilbeefy.api.accesso;

import java.util.UUID;

/**
 * Porta verso il provider di identità: dice se un utente appartiene all'azienda. Definita qui e implementata in
 * {@code identita/} (le dipendenze vanno solo verso il basso). Serve a non assegnare ruoli a identificativi
 * inesistenti o di altre aziende, che altrimenti conterebbero come «titolari» del ruolo di sistema.
 */
public interface VerificaUtentiAzienda {

    /** {@code true} se l'utente con quel {@code sub} esiste nell'azienda indicata. */
    boolean esiste(UUID tenantId, String utente);
}
