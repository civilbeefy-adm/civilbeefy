package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.Set;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Contratto JSON dei ruoli dell'azienda ({@code /api/roles}, ADR 0035): campi in inglese, come il resto delle
 * API. Non contiene mai nomi, email o altri dati degli utenti: solo codici e conteggi.
 */
public final class GestioneRuoliDtos {

    private GestioneRuoliDtos() {
    }

    /**
     * Un ruolo dell'azienda con i suoi permessi (per il ruolo di sistema: l'intero catalogo, calcolato).
     *
     * @param kind     {@code system}, {@code standard} o {@code custom}
     * @param version  contatore delle modifiche alla definizione, da rimandare in {@link RuoloInput#version()}
     * @param userCount utenti a cui il ruolo è assegnato
     */
    public record RuoloDto(String code, String label, String kind, boolean customized, String dataScope,
            long version, String templateCode, Integer templateVersion, Set<String> permissions, int userCount,
            AggiornamentoModelloDto templateUpdate) {
    }

    /**
     * Nuova versione del modello di un ruolo standard personalizzato (voce 2.8): che cosa cambierebbe se
     * l'amministratore la applicasse. {@code added} sono i permessi che il ruolo riceverebbe, {@code removed} quelli
     * che perderebbe (aggiunti dall'azienda e assenti dal modello).
     */
    public record AggiornamentoModelloDto(int version, String label, String dataScope, Set<String> added,
            Set<String> removed) {
    }

    /** Scelta sulla nuova versione del modello: {@code apply} o {@code ignore}, per la versione indicata. */
    public record DecisioneModelloInput(
            @NotNull @Pattern(regexp = "apply|ignore") String action,
            @NotNull Integer templateVersion) {
    }

    /** Permesso del catalogo, con l'indicazione se chi agisce può concederlo in questo momento. */
    public record PermessoConcedibileDto(String code, String module, String level, String label,
            Set<String> implies, boolean interfaceOnly, boolean grantable, String reason) {
    }

    public record AssegnazioneDto(String userId, List<String> roles) {
    }

    public record NuovoRuoloInput(
            @NotNull @Pattern(regexp = "[a-z0-9-]{2,40}", message = "il codice è di 2-40 caratteri tra a-z, 0-9 e -") String code,
            @NotBlank @Size(max = 60) String label,
            @NotNull Set<@NotBlank @Size(max = 100) String> permissions,
            @Pattern(regexp = "all|assigned") String dataScope) {
    }

    /** Sostituzione completa di etichetta, permessi e ambito; {@code version} opzionale per il blocco ottimistico. */
    public record RuoloInput(
            @NotBlank @Size(max = 60) String label,
            @NotNull Set<@NotBlank @Size(max = 100) String> permissions,
            @Pattern(regexp = "all|assigned") String dataScope,
            Long version) {
    }
}
