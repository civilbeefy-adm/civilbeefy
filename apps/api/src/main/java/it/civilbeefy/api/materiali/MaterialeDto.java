package it.civilbeefy.api.materiali;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Materiale dell'elenco come lo vede il client. {@code unitCost} è null per chi non ha {@code materiali-elenco:view}
 * (chi controlla i DDT vede l'elenco per abbinare le righe, non i costi). {@code quantityIn} è la quantità caricata
 * nei cantieri visibili (o nel cantiere richiesto), {@code quantityUsed} quella usata (voce 1.14c) e
 * {@code quantityStock} la giacenza (caricato meno usato).
 */
public record MaterialeDto(UUID id, String name, String unit, String category, BigDecimal unitCost,
                           String supplierName, BigDecimal minStock, String notes, boolean active,
                           BigDecimal quantityIn, BigDecimal quantityUsed, BigDecimal quantityStock,
                           long version) {

    /** Corpo di {@code PUT /api/materials/{id}}. */
    public record Input(
            @NotBlank @Size(max = 200) String name,
            @NotBlank @Size(max = 20) String unit,
            @Size(max = 100) String category,
            @DecimalMin("0") BigDecimal unitCost,
            @Size(max = 200) String supplierName,
            @DecimalMin("0") BigDecimal minStock,
            @Size(max = 2000) String notes,
            Boolean active) {
    }

    static MaterialeDto from(Materiale m, boolean costi, MaterialeRepository.Quantita q) {
        BigDecimal caricato = q == null || q.getQuantity() == null ? BigDecimal.ZERO : q.getQuantity();
        BigDecimal usato = q == null || q.getUsed() == null ? BigDecimal.ZERO : q.getUsed();
        return new MaterialeDto(m.getId(), m.getName(), m.getUnit(), m.getCategory(), costi ? m.getUnitCost() : null,
                m.getSupplierName(), m.getMinStock(), m.getNotes(), m.isActive(), caricato, usato,
                caricato.subtract(usato), m.getVersion());
    }
}
