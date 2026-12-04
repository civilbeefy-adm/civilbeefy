package it.civilbeefy.api.accesso;

/**
 * Permessi applicativi. Sono le autorità controllate dagli endpoint ({@code @PreAuthorize}).
 * Il codice (es. {@code attachments:write}) è condiviso con il frontend.
 */
public enum Permesso {
    ASSISTANT_USE("assistant:use"),
    NOTIFICATIONS_SEND("notifications:send"),
    USERS_MANAGE("users:manage"),
    ATTACHMENTS_READ("attachments:read"),
    ATTACHMENTS_WRITE("attachments:write"),
    /** Menu: voci della direzione (numeri, costi, contabilità, fatture). Oggi solo mostra/nasconde la navigazione. */
    MANAGEMENT_VIEW("management:view"),
    /** Menu: voci di coordinamento del cantiere (personale, inventario, DDT, archivio contratti). */
    SITE_COORDINATE("site:coordinate"),
    /** Menu: voci di chi lavora in cantiere (ore, squadra, carica DDT, materiale usato). */
    SITE_WORK("site:work"),
    /** Menu: consultare i dati di cantiere (cantieri, Gantt e WBS, rapportino del giorno, richieste di offerta, ore e gasolio). */
    SITE_VIEW("site:view"),
    /** Menu: voci del caposquadra («La mia squadra»), distinte da quelle di chi lavora in cantiere. */
    SITE_TEAM("site:team"),
    /** Gestire ruoli e assegnazioni dell'azienda (API {@code /api/roles}, ADR 0035); per impostazione solo il ruolo di sistema. Distinto da {@code users:manage}. */
    ROLES_MANAGE("roles:manage");

    private final String code;

    Permesso(String code) {
        this.code = code;
    }

    public String code() {
        return code;
    }

    /** Permesso con il codice indicato (es. {@code attachments:read}), se esiste. */
    public static java.util.Optional<Permesso> fromCode(String code) {
        for (Permesso permission : values()) {
            if (permission.code.equals(code)) {
                return java.util.Optional.of(permission);
            }
        }
        return java.util.Optional.empty();
    }
}
