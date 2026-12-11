package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/**
 * Dati del contratto usati dalla Contabilità (voce 1.17a): spese generali %, utile % e giorni di pagamento dei SAL dei
 * subappaltatori. Committente, importo e costo da gara restano nella scheda cantiere. {@code id} è quello del cantiere;
 * codice, nome e stato servono alle pagine della Contabilità per scegliere il cantiere anche a chi non ha l'elenco
 * cantieri (l'Amministrativo); committente e importo del contratto servono alla contabilità attiva e alla situazione
 * (voci 1.17c-d), in sola lettura.
 */
public record DatiContrattoDto(UUID id, String code, String name, String status, String client, BigDecimal amount,
                               BigDecimal overheadPct, BigDecimal profitPct, Integer paymentDays) {

    public record Input(@DecimalMin("0") @DecimalMax("100") BigDecimal overheadPct,
                        @DecimalMin("0") @DecimalMax("100") BigDecimal profitPct,
                        @Min(0) @Max(3650) Integer paymentDays) {
    }
}
