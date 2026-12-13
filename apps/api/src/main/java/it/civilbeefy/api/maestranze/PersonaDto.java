package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Persona dell'elenco come la vede il client (voce 1.12a). */
public record PersonaDto(UUID id, String kind, String firstName, String lastName, String qualification,
                         String companyName, BigDecimal hourlyCost, String phone, String email, boolean active,
                         UUID siteId, LocalDate siteFrom, LocalDate siteUntil, boolean teamLeader,
                         UUID teamLeaderId, String userId, String notes, long version) {

    public record Input(
            @NotNull @Pattern(regexp = "company|subcontract|piecework") String kind,
            @NotBlank @Size(max = 100) String firstName,
            @NotBlank @Size(max = 100) String lastName,
            @Size(max = 100) String qualification,
            @Size(max = 200) String companyName,
            @NotNull @DecimalMin("0") @DecimalMax("9999.99") BigDecimal hourlyCost,
            @Size(max = 40) String phone,
            @Email @Size(max = 200) String email,
            boolean active,
            UUID siteId,
            LocalDate siteFrom,
            LocalDate siteUntil,
            boolean teamLeader,
            UUID teamLeaderId,
            @Size(max = 100) String userId,
            @Size(max = 2000) String notes) {

        /** Subappalto e cottimo indicano sempre la ditta per cui lavora la persona. */
        @AssertTrue(message = "Indica la ditta per subappalto e cottimo")
        public boolean isDittaIndicata() {
            return "company".equals(kind) || (companyName != null && !companyName.isBlank());
        }

        @AssertTrue(message = "La data di fine non precede l'inizio")
        public boolean isDateImpegnoCoerenti() {
            return siteFrom == null || siteUntil == null || !siteUntil.isBefore(siteFrom);
        }
    }

    static PersonaDto from(Persona p) {
        return new PersonaDto(p.getId(), p.getKind(), p.getFirstName(), p.getLastName(), p.getQualification(),
                p.getCompanyName(), p.getHourlyCost(), p.getPhone(), p.getEmail(), p.isActive(), p.getSiteId(),
                p.getSiteFrom(), p.getSiteUntil(), p.isTeamLeader(), p.getTeamLeaderId(), p.getUserId(), p.getNotes(), p.getVersion());
    }
}
