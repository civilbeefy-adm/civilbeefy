package it.civilbeefy.api.accesso;

import java.util.EnumSet;
import java.util.Optional;
import java.util.Set;

/**
 * Ruoli applicativi (profili utente), assegnati nel provider di identità (Keycloak, realm role).
 * Ogni ruolo concede un insieme di {@link Permesso}: la mappatura sta qui, nel backend,
 * così cambiare cosa può fare un ruolo non richiede di toccare Keycloak.
 */
public enum Ruolo {
    /** Amministratore dell'azienda: tutte le funzioni. È il primo utente fornito all'azienda (ruolo di sistema). */
    ADMIN("admin", EnumSet.allOf(Permesso.class)),
    /** Operatore: lavora sui dati e usa l'assistente. */
    OPERATOR("operator", EnumSet.of(Permesso.ASSISTANT_USE, Permesso.ATTACHMENTS_READ, Permesso.ATTACHMENTS_WRITE)),
    /** Consultazione: sola lettura. */
    VIEWER("viewer", EnumSet.of(Permesso.ATTACHMENTS_READ));

    // I ruoli specifici di un verticale (es. di sito) si aggiungono qui sotto, insieme ai Permesso
    // che concedono, e si distinguono dai ruoli d'account in isDiAccount().

    private final String code;
    private final Set<Permesso> permissions;

    Ruolo(String code, Set<Permesso> permissions) {
        this.code = code;
        this.permissions = permissions;
    }

    public String code() {
        return code;
    }

    public Set<Permesso> permissions() {
        return permissions;
    }

    /**
     * Codici delle voci di menu ({@link VociMenu}) che il ruolo base concede finché i permessi arrivano dal token
     * (sorgenti {@code claim} e {@code ibrido}): l'amministratore le ha tutte, l'operatore quelle di chi lavora in
     * cantiere (modificare) e di consultazione del cantiere (vedere), la consultazione nessuna. Con la sorgente
     * {@code db} contano solo i ruoli dell'azienda.
     */
    public Set<String> vociDiMenu() {
        return switch (this) {
            case ADMIN -> VociMenu.tutti();
            case OPERATOR -> {
                Set<String> voci = new java.util.HashSet<>(VociMenu.modifica(VociMenu.Area.LAVORO));
                voci.addAll(VociMenu.consultazione(VociMenu.Area.CANTIERE, VociMenu.Area.LAVORO));
                yield Set.copyOf(voci);
            }
            case VIEWER -> Set.of();
        };
    }

    /**
     * {@code true} per i ruoli d'account ({@code admin}, {@code operator}, {@code viewer}), {@code false}
     * per quelli di sito (specifici di un verticale). Un utente ne può avere uno per gruppo (voce 5.12 della roadmap).
     */
    public boolean isDiAccount() {
        return this == ADMIN || this == OPERATOR || this == VIEWER;
    }

    /** Ruolo con il codice indicato; i ruoli sconosciuti (es. quelli tecnici di Keycloak) sono ignorati. */
    public static Optional<Ruolo> fromCode(String code) {
        for (Ruolo role : values()) {
            if (role.code.equals(code)) {
                return Optional.of(role);
            }
        }
        return Optional.empty();
    }
}
