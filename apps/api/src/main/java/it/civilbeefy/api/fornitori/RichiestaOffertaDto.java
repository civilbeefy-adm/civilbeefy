package it.civilbeefy.api.fornitori;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Richiesta di offerta come la vede il client (voce 1.18b). Gli importi delle offerte ({@code amount},
 * {@code unitPrice}) sono null per chi non chiede né lavora le richieste (né {@code fornitori-offerte:edit} né
 * {@code quote-requests:manage}).
 */
public record RichiestaOffertaDto(UUID id, UUID siteId, String code, String description, String category,
                                  LocalDate neededBy, String urgency, String notes, String suggestedSupplier,
                                  List<Riga> lines, List<Azienda> suppliers, List<Offerta> offers, String status,
                                  String previousStatus, String rejectionReason, UUID chosenOfferId,
                                  String chosenSupplier, UUID chosenSupplierId, LocalDate orderedOn,
                                  LocalDate expectedDelivery, LocalDate arrivedOn, String requestedBy,
                                  String requestedByName, Instant createdAt, Instant updatedAt, long version) {

    static final String CATEGORIE = "materials|rentals|subcontract|piecework|services|professionals|other";
    static final String STATI = "sent|taken|requested|received|ordered|arrived|rejected|cancelled";

    /** Una riga della richiesta: un materiale dell'Elenco materiali, o una descrizione libera (decisione 6). */
    public record Riga(
            @NotNull UUID id,
            UUID materialId,
            @NotBlank @Size(max = 500) String description,
            @DecimalMin("0") @DecimalMax("999999999.999") BigDecimal quantity,
            @Size(max = 20) String unit) {
    }

    /** Un'azienda interpellata: il nome come testo, la scheda dell'Indagine di mercato se c'è. */
    public record Azienda(@NotBlank @Size(max = 300) String name, UUID supplierId) {
    }

    /** Prezzo unitario (IVA esclusa) di una riga della richiesta in un'offerta. */
    public record PrezzoRiga(
            @NotNull UUID lineId,
            @DecimalMin("0") @DecimalMax("999999999.9999") BigDecimal unitPrice) {
    }

    /** Un'offerta ricevuta: il totale si calcola dai prezzi delle righe quando ci sono. */
    public record Offerta(
            @NotNull UUID id,
            @NotBlank @Size(max = 300) String supplierName,
            @DecimalMin("0") @DecimalMax("999999999999.99") BigDecimal amount,
            LocalDate deliveryDate,
            @Size(max = 2000) String notes,
            @Size(max = 200) List<@Valid @NotNull PrezzoRiga> lines) {
    }

    public record Input(
            @NotNull UUID siteId,
            @NotBlank @Pattern(regexp = "RDO-\\d{4}-[A-Z0-9]{4}") String code,
            @NotBlank @Size(max = 2000) String description,
            @NotNull @Pattern(regexp = CATEGORIE) String category,
            LocalDate neededBy,
            @Pattern(regexp = "normal|urgent") String urgency,
            @Size(max = 4000) String notes,
            @Size(max = 300) String suggestedSupplier,
            @NotEmpty @Size(max = 200) List<@Valid @NotNull Riga> lines,
            @Size(max = 50) List<@Valid @NotNull Azienda> suppliers,
            @Size(max = 50) List<@Valid @NotNull Offerta> offers,
            @Pattern(regexp = STATI) String status,
            @Size(max = 2000) String rejectionReason,
            UUID chosenOfferId,
            LocalDate expectedDelivery,
            LocalDate arrivedOn) {
    }

    static RichiestaOffertaDto from(RichiestaOfferta r, boolean importi) {
        List<Offerta> offerte = importi ? r.getOffers() : r.getOffers().stream()
                .map(o -> new Offerta(o.id(), o.supplierName(), null, o.deliveryDate(), o.notes(),
                        o.lines() == null ? List.of() : o.lines().stream()
                                .map(p -> new PrezzoRiga(p.lineId(), null)).toList()))
                .toList();
        return new RichiestaOffertaDto(r.getId(), r.getSiteId(), r.getCode(), r.getDescription(), r.getCategory(),
                r.getNeededBy(), r.getUrgency(), r.getNotes(), r.getSuggestedSupplier(), r.getLines(),
                r.getSuppliers(), offerte, r.getStatus(), r.getPreviousStatus(), r.getRejectionReason(),
                r.getChosenOfferId(), r.getChosenSupplier(), r.getChosenSupplierId(), r.getOrderedOn(),
                r.getExpectedDelivery(), r.getArrivedOn(), r.getRequestedBy(), r.getRequestedByName(),
                r.getCreatedAt(), r.getUpdatedAt(), r.getVersion());
    }
}
