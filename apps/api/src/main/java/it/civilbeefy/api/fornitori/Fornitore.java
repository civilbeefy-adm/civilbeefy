package it.civilbeefy.api.fornitori;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Azienda scritta nell'Indagine di mercato (voce 1.18a). {@code nameKey} è il nome normalizzato
 * ({@link NomiAziende#chiave}) che la abbina alle aziende degli altri moduli. Cancellazione logica (ADR 0018).
 */
@Entity
@Table(name = "suppliers")
public class Fornitore {

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(nullable = false)
    private String name;

    @Column(name = "name_key", nullable = false)
    private String nameKey;

    @Column(nullable = false)
    private String category;

    @Column(name = "vat_number")
    private String vatNumber;

    private String address;
    private String city;
    private String keywords;

    @Column(name = "contact_name")
    private String contactName;

    private String phone;
    private String email;
    private String pec;
    private String website;
    private Short rating;
    private String notes;

    @Column(nullable = false)
    private boolean active = true;

    @Version
    @Column(nullable = false)
    private long version;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Column(name = "created_by")
    private String createdBy;

    @Column(name = "updated_by")
    private String updatedBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Fornitore() {
    }

    Fornitore(UUID id, UUID tenantId, String utente, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.createdBy = utente;
        this.createdAt = at;
    }

    void scrivi(FornitoreDto.Input i, String partitaIva, String utente, Instant at) {
        this.name = i.name().strip();
        this.nameKey = NomiAziende.chiave(this.name);
        this.category = i.category() == null ? "other" : i.category();
        this.vatNumber = partitaIva;
        this.address = vuotoANull(i.address());
        this.city = vuotoANull(i.city());
        this.keywords = vuotoANull(i.keywords());
        this.contactName = vuotoANull(i.contactName());
        this.phone = vuotoANull(i.phone());
        this.email = vuotoANull(i.email());
        this.pec = vuotoANull(i.pec());
        this.website = vuotoANull(i.website());
        this.rating = i.rating() == null ? null : i.rating().shortValue();
        this.notes = vuotoANull(i.notes());
        this.active = i.active() == null || i.active();
        this.deletedAt = null;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    void cancella(String utente, Instant at) {
        this.deletedAt = at;
        this.updatedBy = utente;
        this.updatedAt = at;
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    private static String vuotoANull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getNameKey() { return nameKey; }
    public String getCategory() { return category; }
    public String getVatNumber() { return vatNumber; }
    public String getAddress() { return address; }
    public String getCity() { return city; }
    public String getKeywords() { return keywords; }
    public String getContactName() { return contactName; }
    public String getPhone() { return phone; }
    public String getEmail() { return email; }
    public String getPec() { return pec; }
    public String getWebsite() { return website; }
    public Integer getRating() { return rating == null ? null : rating.intValue(); }
    public String getNotes() { return notes; }
    public boolean isActive() { return active; }
    public long getVersion() { return version; }
}
