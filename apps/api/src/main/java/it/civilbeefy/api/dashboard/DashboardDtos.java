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

/**
 * Contratti dell'API della dashboard clienti (solo console di piattaforma). Ricavi e margine sono netti
 * di IVA (gli incassi si scorporano con l'aliquota della loro scadenza); i ritardi sono lordi, come nei pagamenti.
 */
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

    /** Un mese del periodo: costi, ricavi attesi (per competenza) e incassati (per data di incasso), netti. */
    public record MeseDto(String month, BigDecimal costs, BigDecimal expected, BigDecimal collected) {
    }

    public record ScadenzaLicenzaDto(UUID tenantId, String name, Instant validUntil) {
    }

    /** Pagamento in ritardo: residuo lordo delle scadenze già scadute, dalla più vecchia. */
    public record RitardoDto(UUID tenantId, String name, LocalDate oldestDueOn, BigDecimal amountGross) {
    }

    /** Contratto in scadenza (data di fine entro 90 giorni). */
    public record ScadenzaContrattoDto(UUID tenantId, String name, String title, LocalDate endsOn) {
    }

    /**
     * Riga della tabella per cliente. {@code usedUsers} = -1 se il provider di identità non risponde.
     * {@code monthlyFee}: quota netta di oggi dalla condizione in vigore ({@code null} se non ce n'è una);
     * {@code collected}: incassato netto nel periodo; {@code overdue}: residuo lordo in ritardo a oggi;
     * {@code margin} = incassato − costi attribuiti; {@code contractEndsOn}: fine del contratto più recente.
     */
    public record ClienteDto(UUID tenantId, String name, String status, Integer maxUsers, int usedUsers,
                             Instant licenseValidUntil, BigDecimal attributedCosts, BigDecimal monthlyFee,
                             BigDecimal collected, BigDecimal overdue, BigDecimal margin, LocalDate contractEndsOn) {

        ClienteDto withUsedUsers(int used) {
            return new ClienteDto(tenantId, name, status, maxUsers, used, licenseValidUntil, attributedCosts,
                    monthlyFee, collected, overdue, margin, contractEndsOn);
        }
    }

    public record DashboardDto(PeriodoDto period,
                               Map<String, Long> clientsByStatus,
                               ConfrontoDto newClients,
                               ConfrontoDto lostClients,
                               long purchasedUsers,
                               long usedUsers,
                               ConfrontoDto costs,
                               ConfrontoDto expectedRevenue,
                               ConfrontoDto collectedRevenue,
                               ConfrontoDto margin,
                               BigDecimal monthlyRecurringRevenue,
                               BigDecimal generalCosts,
                               BigDecimal attributedCosts,
                               Map<String, BigDecimal> costsByCategory,
                               List<MeseDto> costsByMonth,
                               List<ScadenzaLicenzaDto> expiringLicenses,
                               List<ScadenzaContrattoDto> expiringContracts,
                               List<RitardoDto> overduePayments,
                               List<ClienteDto> clients) {
    }
}
