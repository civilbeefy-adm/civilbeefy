package it.civilbeefy.api.cantieri;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Cantiere come lo vede il client. Tre sezioni, ciascuna con il suo permesso di modifica
 * ({@code cantieri-dati:edit}, {@code cantieri-nomine:edit}, {@code cantieri-contatti:edit}); l'input porta solo
 * le sezioni che l'utente vuole cambiare.
 */
public record CantiereDto(UUID id, String code, String name, String client, String cig, String cup, String address,
                          BigDecimal amount, BigDecimal bidCost, LocalDate deliveryDate, LocalDate endDate,
                          String status, int progress, String managerId, BigDecimal costsManual,
                          BigDecimal invoicedManual, BigDecimal collectedManual, Map<String, Object> thresholds,
                          Map<String, Object> appointments, List<Map<String, Object>> contacts, long version) {

    /** Anagrafica, importi, soglie e andamento. */
    public record Dati(
            /** Facoltativo: assente o vuoto = nessun codice. */
            @Size(max = 40) String code,
            @NotBlank @Size(max = 200) String name,
            @Size(max = 200) String client,
            @Size(max = 20) String cig,
            @Size(max = 20) String cup,
            @Size(max = 300) String address,
            @NotNull @DecimalMin("0") BigDecimal amount,
            @NotNull @DecimalMin("0") BigDecimal bidCost,
            LocalDate deliveryDate,
            LocalDate endDate,
            @NotNull @Pattern(regexp = "running|suspended|closed") String status,
            @Min(0) @Max(100) int progress,
            @Size(max = 100) String managerId,
            @NotNull @DecimalMin("0") BigDecimal costsManual,
            @NotNull @DecimalMin("0") BigDecimal invoicedManual,
            @NotNull @DecimalMin("0") BigDecimal collectedManual,
            @NotNull @Size(max = 20) Map<String, Object> thresholds) {
    }

    public record Input(
            @Valid Dati dati,
            @Size(max = 30) Map<String, Object> appointments,
            @Size(max = 100) List<Map<String, Object>> contacts) {
    }

    public static CantiereDto from(Cantiere c) {
        return new CantiereDto(c.getId(), c.getCode(), c.getName(), c.getClient(), c.getCig(), c.getCup(),
                c.getAddress(), c.getAmount(), c.getBidCost(), c.getDeliveryDate(), c.getEndDate(), c.getStatus(),
                c.getProgress(), c.getManagerId(), c.getCostsManual(), c.getInvoicedManual(),
                c.getCollectedManual(), c.getThresholds(), c.getAppointments(), c.getContacts(), c.getVersion());
    }
}
