package it.civilbeefy.api.cantieri;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Baseline di un cantiere come la vede il client. */
public record BaselineCantiereDto(UUID id, UUID siteId, String name, List<RigaBaseline> tasks, Instant createdAt,
                                  long version) {

    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Size(max = 100) String name,
            @NotNull @Size(max = 2000) List<@NotNull @Valid RigaBaseline> tasks) {
    }

    static BaselineCantiereDto from(BaselineCantiere b) {
        return new BaselineCantiereDto(b.getId(), b.getSiteId(), b.getName(), b.getTasks(), b.getCreatedAt(),
                b.getVersion());
    }
}
