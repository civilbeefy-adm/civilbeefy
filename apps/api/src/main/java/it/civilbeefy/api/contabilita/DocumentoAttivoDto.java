package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Documento della contabilità attiva come lo vede il client (voce 1.17c). {@code collected} vale
 * {@code collectedOn != null}; {@code settledAmount} (accordo bonario) è quanto chiedevano le riserve chiuse.
 */
public record DocumentoAttivoDto(UUID id, UUID siteId, String kind, String number, LocalDate docDate,
                                 BigDecimal amount, BigDecimal vatRate, String description, String client,
                                 UUID salId, LocalDate dueDate, boolean collected, LocalDate collectedOn,
                                 BigDecimal requestedAmount, List<UUID> settledReserves, BigDecimal settledAmount,
                                 long version) {

    static DocumentoAttivoDto from(DocumentoAttivo d) {
        return new DocumentoAttivoDto(d.getId(), d.getSiteId(), d.getKind(), d.getNumber(), d.getDocDate(),
                d.getAmount(), d.getVatRate(), d.getDescription(), d.getClient(), d.getSalId(), d.getDueDate(),
                d.isCollected(), d.getCollectedOn(), d.getRequestedAmount(), d.getSettledReserves(),
                d.getSettledAmount(), d.getVersion());
    }

    public record Input(
            @NotNull UUID siteId,
            @NotNull @Pattern(regexp = "sal|invoice|economy_list|settlement|reserve") String kind,
            @NotBlank @Size(max = 50) String number,
            @NotNull LocalDate docDate,
            @DecimalMin("-999999999999.99") @DecimalMax("999999999999.99") BigDecimal amount,
            @DecimalMin("0") @DecimalMax("100") BigDecimal vatRate,
            @Size(max = 2000) String description,
            @Size(max = 200) String client,
            UUID salId,
            LocalDate dueDate,
            LocalDate collectedOn,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal requestedAmount,
            @Size(max = 200) List<@NotNull UUID> settledReserves) {

        public Input {
            // Ogni tipo tiene solo i suoi campi: il collegamento al SAL è della lista in economia, le riserve chiuse
            // dell'accordo bonario, l'importo richiesto della riserva.
            salId = DocumentoAttivo.LISTA.equals(kind) ? salId : null;
            settledReserves = settledReserves == null || !DocumentoAttivo.ACCORDO.equals(kind) ? List.of()
                    : List.copyOf(settledReserves);
            requestedAmount = DocumentoAttivo.RISERVA.equals(kind) ? requestedAmount : null;
        }

        @AssertTrue(message = "La lista in economia va collegata a un SAL")
        public boolean isListaCollegata() {
            return !DocumentoAttivo.LISTA.equals(kind) || salId != null;
        }

        @AssertTrue(message = "La riserva ha l'importo richiesto")
        public boolean isRiservaCompleta() {
            return !DocumentoAttivo.RISERVA.equals(kind) || requestedAmount != null;
        }

        @AssertTrue(message = "Si segnano incassati solo SAL, fatture e accordi bonari")
        public boolean isIncassoCoerente() {
            return collectedOn == null || incassabile(kind);
        }

        @AssertTrue(message = "La scadenza non può essere prima della data del documento")
        public boolean isScadenzaCoerente() {
            return dueDate == null || docDate == null || !dueDate.isBefore(docDate);
        }
    }

    static boolean incassabile(String kind) {
        return DocumentoAttivo.SAL.equals(kind) || DocumentoAttivo.FATTURA.equals(kind)
                || DocumentoAttivo.ACCORDO.equals(kind);
    }
}
