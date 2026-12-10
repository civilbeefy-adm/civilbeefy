package it.civilbeefy.api.accesso;

/**
 * Permessi applicativi. Sono le autorità controllate dagli endpoint ({@code @PreAuthorize}).
 * Il codice (es. {@code attachments:write}) è condiviso con il frontend. I permessi delle voci di menu
 * (vedere e modificare) non sono qui: li genera {@link VociMenu}.
 */
public enum Permesso {
    ASSISTANT_USE("assistant:use"),
    NOTIFICATIONS_SEND("notifications:send"),
    USERS_MANAGE("users:manage"),
    ATTACHMENTS_READ("attachments:read"),
    ATTACHMENTS_WRITE("attachments:write"),
    /** Gestire ruoli e assegnazioni dell'azienda (API {@code /api/roles}, ADR 0035); per impostazione solo il ruolo di sistema. Distinto da {@code users:manage}. */
    ROLES_MANAGE("roles:manage"),
    /** Vedere e modificare i dati anagrafici della propria azienda (popup dal nome azienda); la console riceve un avviso. */
    COMPANY_MANAGE("company:manage");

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
