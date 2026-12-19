-- ---------------------------------------------------------------------
-- Fornitori: richieste di offerta del capocantiere (voce 1.18b della roadmap, docs/moduli/fornitori.md, decisioni 1–3
-- e 6).
-- ---------------------------------------------------------------------

-- Una richiesta di offerta: la crea il capocantiere per un suo cantiere, la lavora l'ufficio approvvigionamenti
-- (quote-requests:manage). Sei passi (sent → taken → requested → received → ordered → arrived) più due uscite
-- (rejected dall'ufficio, cancelled dal richiedente); previous_status è il passo a cui torna una richiesta riaperta.
-- Righe, aziende interpellate e offerte (con il prezzo unitario per riga) stanno in colonne JSONB validate dall'API,
-- come le righe dei DDT e delle fatture di manutenzione: si scrivono sempre insieme alla richiesta. I documenti
-- (computo, disegni, schede tecniche, foto) sono allegati con entity_type = 'quote_requests'.
CREATE TABLE quote_requests (
    id                  UUID PRIMARY KEY,                             -- UUID v7 dal client
    tenant_id           UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id             UUID        NOT NULL REFERENCES sites (id),
    code                TEXT        NOT NULL,                         -- RDO-2612-K7QM, generato dal client
    description         TEXT        NOT NULL,
    category            TEXT        NOT NULL DEFAULT 'materials'
        CHECK (category IN ('materials', 'rentals', 'subcontract', 'piecework', 'services', 'professionals', 'other')),
    needed_by           DATE,
    urgency             TEXT        NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'urgent')),
    notes               TEXT,
    suggested_supplier  TEXT,
    lines               JSONB       NOT NULL DEFAULT '[]'::jsonb,
    suppliers           JSONB       NOT NULL DEFAULT '[]'::jsonb,
    offers              JSONB       NOT NULL DEFAULT '[]'::jsonb,
    status              TEXT        NOT NULL DEFAULT 'sent'
        CHECK (status IN ('sent', 'taken', 'requested', 'received', 'ordered', 'arrived', 'rejected', 'cancelled')),
    previous_status     TEXT,
    rejection_reason    TEXT,
    chosen_offer_id     UUID,
    chosen_supplier     TEXT,
    chosen_supplier_id  UUID REFERENCES suppliers (id),
    ordered_on          DATE,
    expected_delivery   DATE,
    arrived_on          DATE,
    requested_by        TEXT        NOT NULL,
    requested_by_name   TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('quote_requests');
CALL enable_tenant_rls('quote_requests');

CREATE INDEX quote_requests_tenant_id_idx ON quote_requests (tenant_id);
CREATE UNIQUE INDEX quote_requests_code_uq ON quote_requests (tenant_id, code);
CREATE INDEX quote_requests_site_idx ON quote_requests (tenant_id, site_id, status) WHERE deleted_at IS NULL;

-- La storia di una richiesta: messaggi tra cantiere e ufficio (kind = 'message', li scrive chiunque veda la richiesta,
-- anche senza rete) e passaggi di stato (kind = 'status', li scrive solo l'API).
CREATE TABLE quote_request_events (
    id           UUID PRIMARY KEY,                                    -- UUID v7 dal client (o dall'API per i passaggi)
    tenant_id    UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    request_id   UUID        NOT NULL REFERENCES quote_requests (id),
    kind         TEXT        NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'status')),
    text         TEXT,
    status_to    TEXT,
    author       TEXT        NOT NULL,
    author_name  TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('quote_request_events');
CALL enable_tenant_rls('quote_request_events');

CREATE INDEX quote_request_events_tenant_id_idx ON quote_request_events (tenant_id);
CREATE INDEX quote_request_events_request_idx ON quote_request_events (tenant_id, request_id, created_at)
    WHERE deleted_at IS NULL;
