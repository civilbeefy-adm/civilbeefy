package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/**
 * Dati del contratto usati dalla Contabilità (voce 1.17a): spese generali %, utile % e giorni di pagamento dei SAL dei
 * subappaltatori. Committente, importo e costo da gara restano nella scheda cantiere. {@code id} è quello del cantiere.
 */
public record DatiContrattoDto(UUID id, BigDecimal overheadPct, BigDecimal profitPct, Integer paymentDays) {

    public record Input(@DecimalMin("0") @DecimalMax("100") BigDecimal overheadPct,
                        @DecimalMin("0") @DecimalMax("100") BigDecimal profitPct,
                        @Min(0) @Max(3650) Integer paymentDays) {
    }
}
