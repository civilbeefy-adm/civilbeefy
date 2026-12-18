package it.civilbeefy.api.fornitori;

import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Azienda dell'elenco unico (voce 1.18a). {@code id} è null per un'azienda trovata solo negli altri moduli
 * ({@code toComplete}: «Scheda da completare»); {@code key} è il nome normalizzato che le abbina. {@code vatValid} è
 * null senza partita IVA, false se la cifra di controllo non torna (avviso). {@code foundIn}: moduli in cui compare
 * ({@code materials}, {@code delivery_notes}, {@code equipment}, {@code fuel}, {@code workers}, {@code sals});
 * {@code usedFor}: materiali, mezzi e qualifiche per cui è già stata usata.
 */
public record FornitoreDto(UUID id, String key, String name, String category, String vatNumber, Boolean vatValid,
                           String address, String city, String keywords, String contactName, String phone,
                           String email, String pec, String website, Integer rating, String notes, boolean active,
                           long version, boolean toComplete, List<String> usedFor, List<String> foundIn) {

    static final String CATEGORIE = "materials|rentals|subcontract|piecework|services|professionals|other";

    /** Corpo di {@code PUT /api/suppliers/{id}}. */
    public record Input(
            @NotBlank @Size(max = 200) String name,
            @Pattern(regexp = CATEGORIE) String category,
            @Size(max = 20) String vatNumber,
            @Size(max = 300) String address,
            @Size(max = 100) String city,
            @Size(max = 1000) String keywords,
            @Size(max = 200) String contactName,
            @Size(max = 50) String phone,
            @Size(max = 200) String email,
            @Size(max = 200) String pec,
            @Size(max = 300) String website,
            @Min(0) @Max(5) Integer rating,
            @Size(max = 4000) String notes,
            Boolean active) {
    }

    static FornitoreDto from(Fornitore f, List<String> usedFor, List<String> foundIn) {
        return new FornitoreDto(f.getId(), f.getNameKey(), f.getName(), f.getCategory(), f.getVatNumber(),
                f.getVatNumber() == null ? null : NomiAziende.partitaIvaValida(f.getVatNumber()), f.getAddress(),
                f.getCity(), f.getKeywords(), f.getContactName(), f.getPhone(), f.getEmail(), f.getPec(),
                f.getWebsite(), f.getRating(), f.getNotes(), f.isActive(), f.getVersion(), false, usedFor, foundIn);
    }

    /** Azienda trovata solo negli altri moduli: nome come vi è scritto, categoria dedotta dal modulo. */
    static FornitoreDto daCompletare(String key, String name, String category, List<String> usedFor,
                                     List<String> foundIn) {
        return new FornitoreDto(null, key, name, category, null, null, null, null, null, null, null, null, null,
                null, null, null, true, 0, true, usedFor, foundIn);
    }
}
