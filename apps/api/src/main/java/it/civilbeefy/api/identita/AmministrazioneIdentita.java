package it.civilbeefy.api.identita;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException.Kind;

/**
 * Gestione degli utenti delle aziende presso il provider di identità, per la console di piattaforma.
 *
 * <p>È l'unico punto del codice che dipende dalle API amministrative del provider (oggi
 * {@link KeycloakAmministrazioneIdentita}): il resto dell'applicazione legge solo claim OIDC neutri.
 * Ogni operazione su un utente verifica che appartenga all'azienda indicata.
 */
public interface AmministrazioneIdentita {

    /** Nome breve di un ruolo personalizzato: minuscole, cifre e trattini. */
    Pattern NOME_BREVE = Pattern.compile("[a-z0-9-]{2,40}");

    /** Nome completo del ruolo personalizzato: {@code <sigla>.<nome breve>}. */
    static String nomeRuolo(String slug, String shortName) {
        return slug + "." + shortName;
    }

    /** {@code true} se {@code name} è un ruolo personalizzato ben formato dell'azienda con quella sigla. */
    static boolean isRuoloDi(String slug, String name) {
        return name != null && name.startsWith(slug + ".") && NOME_BREVE.matcher(name.substring(slug.length() + 1)).matches();
    }

    /**
     * Ruoli di un utente: almeno un ruolo base d'account o di sito, al più uno per gruppo e senza
     * ripetizioni; in più, ruoli personalizzati dell'azienda {@code slug} ({@code <sigla>.<nome>}), la
     * cui esistenza la verifica il provider. {@code INVALID} se non rispetta le regole.
     */
    static void validaRuoli(List<String> roles, String slug) {
        if (roles == null || roles.isEmpty()) {
            throw new AmministrazioneIdentitaException(Kind.INVALID, "Serve almeno un ruolo");
        }
        int account = 0;
        int site = 0;
        for (String code : roles) {
            Ruolo role = Ruolo.fromCode(code).orElse(null);
            if (role == null) {
                if (!isRuoloDi(slug, code)) {
                    throw new AmministrazioneIdentitaException(Kind.INVALID, "Ruolo non valido: " + code);
                }
            } else if (role.isDiAccount()) {
                account++;
            } else {
                site++;
            }
        }
        if (roles.stream().distinct().count() != roles.size() || account > 1 || site > 1) {
            throw new AmministrazioneIdentitaException(Kind.INVALID,
                    "Al più un ruolo d'account e un ruolo di sito per utente, senza ripetizioni");
        }
        if (account + site == 0) {
            throw new AmministrazioneIdentitaException(Kind.INVALID,
                    "Serve un ruolo d'account o di sito: i ruoli personalizzati si aggiungono ad esso");
        }
    }

    /**
     * Utenti dell'azienda. I ruoli di ogni utente sono quelli base ({@code Ruolo}) più i suoi ruoli
     * personalizzati, con il nome completo.
     */
    List<UtenteTenant> listUsers(UUID tenantId, String slug);

    int countUsers(UUID tenantId);

    /**
     * Crea l'utente con i ruoli (base e personalizzati dell'azienda {@code slug}) e una password
     * provvisoria da cambiare al primo accesso; con {@code temporaryPassword} nullo l'utente nasce senza
     * credenziali e sceglie la password dal link di {@link #inviaInvito}.
     */
    UtenteTenant createUser(UUID tenantId, String slug, NuovoUtenteTenant user, String temporaryPassword);

    /**
     * Attiva o disattiva l'utente e/o ne sostituisce i ruoli (null = invariato). Rifiuta con
     * {@code INVALID} ogni ruolo personalizzato che non sia dell'azienda {@code slug} o non esista.
     */
    UtenteTenant updateUser(UUID tenantId, String slug, String userId, Boolean enabled, List<String> roles);

    /**
     * Invia all'utente l'email con il link per scegliere la password (valido 72 ore). {@code UNAVAILABLE}
     * se il provider non riesce a spedirla (es. server di posta non configurato).
     */
    void inviaInvito(UUID tenantId, String userId);

    /** Nuova password provvisoria; chiude le sessioni aperte. */
    void resetPassword(UUID tenantId, String userId, String temporaryPassword);

    // --- Ruoli personalizzati (ADR 0025) -----------------------------------------------------------

    /** Ruoli personalizzati dell'azienda con la sigla indicata. */
    List<RuoloAziendale> listRoles(String slug);

    /**
     * Crea o sostituisce il ruolo {@code name} (nome completo, con il prefisso {@code <slug>.}) con
     * l'insieme di permessi. Se esisteva e i permessi cambiano, chiude le sessioni degli utenti che lo hanno.
     */
    RuoloAziendale saveRole(String slug, String name, Set<String> permissions);

    /**
     * Cancella il ruolo; {@code CONFLICT} se è ancora assegnato a qualcuno. Restituisce {@code false}
     * (senza effetti) se il ruolo non esisteva: la cancellazione è idempotente.
     */
    boolean deleteRole(String slug, String name);

    /**
     * Elimina tutti gli utenti dell'azienda e i suoi ruoli personalizzati (eliminazione definitiva
     * dell'azienda). Idempotente: se non resta nulla da eliminare non fa nulla.
     */
    void eliminaAzienda(UUID tenantId, String slug);
}
