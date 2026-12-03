package it.civilbeefy.api.dashboard;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Contratti dell'API della dashboard clienti (solo console di piattaforma). */
public final class DashboardDtos {

    private DashboardDtos() {
    }

    public record CostoInput(@NotNull LocalDate incurredOn,
                             @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 2) BigDecimal amountEur,
                             @NotBlank @Size(max = 60) String category,
                             @Size(max = 500) String description,
                             UUID tenantId) {
    }

    public record CostoDto(UUID id, LocalDate incurredOn, BigDecimal amountEur, String category, String description,
                           UUID tenantId, String tenantName, Instant updatedAt) {
    }

    /** Periodo analizzato: {@code to} è escluso. */
    public record PeriodoDto(String type, LocalDate from, LocalDate to, LocalDate previousFrom, LocalDate previousTo) {
    }

    public record ConfrontoDto(BigDecimal current, BigDecimal previous) {
    }

    public record MeseDto(String month, BigDecimal costs) {
    }

    public record ScadenzaLicenzaDto(UUID tenantId, String name, Instant validUntil) {
    }

    /** Riga della tabella per cliente. {@code usedUsers} = -1 se il provider di identità non risponde. */
    public record ClienteDto(UUID tenantId, String name, String status, Integer maxUsers, int usedUsers,
                             Instant licenseValidUntil, BigDecimal attributedCosts) {
    }

    public record DashboardDto(PeriodoDto period,
                               Map<String, Long> clientsByStatus,
                               ConfrontoDto newClients,
                               ConfrontoDto lostClients,
                               long purchasedUsers,
                               long usedUsers,
                               ConfrontoDto costs,
                               BigDecimal generalCosts,
                               BigDecimal attributedCosts,
                               Map<String, BigDecimal> costsByCategory,
                               List<MeseDto> costsByMonth,
                               List<ScadenzaLicenzaDto> expiringLicenses,
                               List<ClienteDto> clients) {
    }
}
