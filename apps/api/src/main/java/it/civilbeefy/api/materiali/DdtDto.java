package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * DDT come lo vede il client (voce 1.14a). I nomi di chi ha caricato, confermato e modificato vengono dalla rubrica
 * dell'azienda ({@code app_users}); {@code duplicates} conta gli altri DDT attivi con lo stesso fornitore e numero.
 */
public record DdtDto(UUID id, UUID siteId, String supplierName, String number, LocalDate noteDate, UUID wbsTaskId,
                     String status, List<Riga> lines, String notes, String aiStatus, String aiError, String uploadedBy,
                     String uploadedByName, Instant createdAt, String confirmedByName, Instant confirmedAt,
                     String modifiedByName, Instant modifiedAt, int duplicates, long version) {

    /**
     * Riga del DDT. {@code materialId} vuoto = materiale nuovo (si crea alla conferma). {@code splitGroup} e
     * {@code originalQuantity} servono a «Duplica»: le righe dello stesso gruppo ripartiscono su più voci WBS la
     * quantità che il DDT dice. {@code uncertain}: l'IA non è sicura della lettura.
     */
    public record Riga(
            @NotNull UUID id,
            @NotBlank @Size(max = 300) String description,
            @DecimalMin("0") BigDecimal quantity,
            @Size(max = 20) String unit,
            UUID materialId,
            boolean uncertain,
            @DecimalMin("0") BigDecimal unitPrice,
            UUID wbsTaskId,
            UUID splitGroup,
            @DecimalMin("0") BigDecimal originalQuantity) {
    }

    /**
     * Corpo di {@code PUT /api/delivery-notes/{id}}. Chi può solo caricare (operaio, caposquadra) scrive cantiere e
     * nota con {@code status = to_review}; chi gestisce i DDT scrive tutto e con {@code confirmed} conferma.
     */
    public record Input(
            @NotNull UUID siteId,
            @Size(max = 200) String supplierName,
            @Size(max = 60) String number,
            LocalDate noteDate,
            UUID wbsTaskId,
            @NotNull @Pattern(regexp = "to_review|confirmed") String status,
            @Size(max = 200) List<@NotNull @Valid Riga> lines,
            @Size(max = 2000) String notes) {

        public List<Riga> righe() {
            return lines == null ? List.of() : lines;
        }
    }

    /** Voce WBS di un cantiere: attività o raggruppamento del Gantt con il codice gerarchico (1, 1.2, 1.2.1). */
    public record VoceWbs(UUID id, String code, String name, int level) {
    }

    /** «I DDT che ho caricato», con il cantiere proposto (quello su cui la persona è impegnata). */
    public record Miei(UUID defaultSiteId, List<DdtDto> notes) {
    }
}
