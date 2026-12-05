package it.civilbeefy.api.identita;

import java.util.List;
import java.util.UUID;


/**
 * Gestione degli utenti delle aziende presso il provider di identità, per la console di piattaforma.
 *
 * <p>È l'unico punto del codice che dipende dalle API amministrative del provider (oggi
 * {@link KeycloakAmministrazioneIdentita}): il resto dell'applicazione legge solo claim OIDC neutri.
 * Ogni operazione su un utente verifica che appartenga all'azienda indicata.
 */
public interface AmministrazioneIdentita {

    /**
     * Utenti dell'azienda. Il provider non conosce i ruoli (stanno nel database, ADR 0035): {@code roles} è vuoto
     * e lo riempie chi chiama.
     */
    List<UtenteTenant> listUsers(UUID tenantId);

    int countUsers(UUID tenantId);

    /**
     * Crea l'utente (senza ruoli: si assegnano nel database) con una password
     * provvisoria da cambiare al primo accesso; con {@code temporaryPassword} nullo l'utente nasce senza
     * credenziali e sceglie la password dal link di {@link #inviaInvito}.
     */
    UtenteTenant createUser(UUID tenantId, NuovoUtenteTenant user, String temporaryPassword);

    /** Attiva o disattiva l'utente (null = invariato). Disattivare chiude le sessioni aperte. */
    UtenteTenant updateUser(UUID tenantId, String userId, Boolean enabled);

    /**
     * Invia all'utente l'email con il link per scegliere la password (valido 72 ore). {@code UNAVAILABLE}
     * se il provider non riesce a spedirla (es. server di posta non configurato).
     */
    void inviaInvito(UUID tenantId, String userId);

    /** Nuova password provvisoria; chiude le sessioni aperte. */
    void resetPassword(UUID tenantId, String userId, String temporaryPassword);

    /**
     * Elimina tutti gli utenti dell'azienda (eliminazione definitiva dell'azienda). Idempotente: se non resta
     * nulla da eliminare non fa nulla.
     */
    void eliminaAzienda(UUID tenantId);
}
