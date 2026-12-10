-- ---------------------------------------------------------------------
-- Attrezzature: parco di proprietà, inventario di cantiere, noleggi e acquisti (voce 1.16a della roadmap,
-- docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- Un'attrezzatura o un mezzo dell'impresa. origin: owned (parco di proprietà, si distribuisce sui cantieri con
-- equipment_assignments), rented (noleggio) o purchased (acquisto) per un cantiere (site_id). detailed = attrezzatura
-- «importante» con scheda (targa o matricola, scadenze), sempre quantità 1; altrimenti riga semplice a quantità.
-- Un'attrezzatura venduta (sold_on) resta per lo storico ma non compare più negli elenchi attivi.
CREATE TABLE equipment (
    id                UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id         UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    name              TEXT           NOT NULL,
    category          TEXT,
    origin            TEXT           NOT NULL DEFAULT 'owned'
        CHECK (origin IN ('owned', 'rented', 'purchased')),
    detailed          BOOLEAN        NOT NULL DEFAULT false,
    serial            TEXT,
    brand_model       TEXT,
    quantity          INTEGER        NOT NULL DEFAULT 1 CHECK (quantity >= 1),
    hourly_cost       NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (hourly_cost >= 0),
    condition         TEXT           NOT NULL DEFAULT 'ok'
        CHECK (condition IN ('ok', 'fault', 'maintenance')),
    inspection_due    DATE,
    insurance_due     DATE,
    maintenance_due   DATE,
    site_id           UUID REFERENCES sites (id),
    supplier          TEXT,
    rental_from       DATE,
    rental_to         DATE,
    rental_rate       NUMERIC(12, 2) CHECK (rental_rate >= 0),
    rental_rate_unit  TEXT CHECK (rental_rate_unit IN ('day', 'month')),
    returned_on       DATE,
    purchase_date     DATE,
    purchase_price    NUMERIC(14, 2) CHECK (purchase_price >= 0),
    sold_on           DATE,
    sale_price        NUMERIC(14, 2) CHECK (sale_price >= 0),
    sale_note         TEXT,
    notes             TEXT,
    created_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CHECK (NOT detailed OR quantity = 1),
    CHECK (origin = 'owned' OR site_id IS NOT NULL),
    CHECK (origin <> 'owned' OR site_id IS NULL)
);
CALL add_sync_columns('equipment');
CALL enable_tenant_rls('equipment');

CREATE INDEX equipment_name_idx ON equipment (tenant_id, name) WHERE deleted_at IS NULL;
CREATE INDEX equipment_site_idx ON equipment (tenant_id, site_id) WHERE deleted_at IS NULL;

-- Quanto di un'attrezzatura di proprietà sta su un cantiere. Una riga per attrezzatura e cantiere; la somma non
-- supera equipment.quantity (lo controlla l'API, con il blocco della riga dell'attrezzatura).
CREATE TABLE equipment_assignments (
    id            UUID PRIMARY KEY,                                   -- UUID v7 dal client
    tenant_id     UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    equipment_id  UUID        NOT NULL REFERENCES equipment (id),
    site_id       UUID        NOT NULL REFERENCES sites (id),
    quantity      INTEGER     NOT NULL CHECK (quantity >= 1),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('equipment_assignments');
CALL enable_tenant_rls('equipment_assignments');

CREATE UNIQUE INDEX equipment_assignments_uq ON equipment_assignments (tenant_id, equipment_id, site_id)
    WHERE deleted_at IS NULL;
CREATE INDEX equipment_assignments_site_idx ON equipment_assignments (tenant_id, site_id) WHERE deleted_at IS NULL;
