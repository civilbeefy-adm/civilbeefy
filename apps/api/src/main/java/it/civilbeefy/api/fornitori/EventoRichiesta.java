package it.civilbeefy.api.fornitori;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * Un passo della storia di una richiesta di offerta (voce 1.18b): un messaggio tra cantiere e ufficio
 * ({@code message}) o un passaggio di stato ({@code status}, scritto solo dall'API). Non si modifica: si scrive una
 * volta.
 */
@Entity
@Table(name = "quote_request_events")
public class EventoRichiesta {

    static final String MESSAGGIO = "message";
    static final String STATO = "status";

    @Id
    private UUID id;

    @Column(name = "tenant_id", nullable = false)
    private UUID tenantId;

    @Column(name = "request_id", nullable = false)
    private UUID requestId;

    @Column(nullable = false)
    private String kind;

    private String text;

    @Column(name = "status_to")
    private String statusTo;

    @Column(nullable = false)
    private String author;

    @Column(name = "author_name")
    private String authorName;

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

    protected EventoRichiesta() {
    }

    EventoRichiesta(UUID id, UUID tenantId, UUID requestId, String kind, String text, String statusTo, String autore,
                    String nome, Instant at) {
        this.id = id;
        this.tenantId = tenantId;
        this.requestId = requestId;
        this.kind = kind;
        this.text = text;
        this.statusTo = statusTo;
        this.author = autore;
        this.authorName = nome;
        this.createdBy = autore;
        this.updatedBy = autore;
        this.createdAt = at;
        this.updatedAt = at;
    }

    boolean isDeleted() {
        return deletedAt != null;
    }

    public UUID getId() { return id; }
    public UUID getTenantId() { return tenantId; }
    public UUID getRequestId() { return requestId; }
    public String getKind() { return kind; }
    public String getText() { return text; }
    public String getStatusTo() { return statusTo; }
    public String getAuthor() { return author; }
    public String getAuthorName() { return authorName; }
    public Instant getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
