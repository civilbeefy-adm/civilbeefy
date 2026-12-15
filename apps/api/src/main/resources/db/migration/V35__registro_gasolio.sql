-- ---------------------------------------------------------------------
-- Attrezzature: registro gasolio (voce 1.16d, docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- Cisterne di cantiere: una cisterna sta su un cantiere e ha una capacità in litri. La giacenza non si salva: è la
-- somma dei carichi meno i rifornimenti ai mezzi (fuel_movements).
CREATE TABLE fuel_tanks (
    id              UUID PRIMARY KEY,                             -- UUID v7 dal client
    tenant_id       UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id         UUID          NOT NULL REFERENCES sites (id),
    name            TEXT          NOT NULL,
    capacity_liters NUMERIC(8, 1) NOT NULL CHECK (capacity_liters > 0),
    notes           TEXT,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('fuel_tanks');
CALL enable_tenant_rls('fuel_tanks');
CREATE INDEX fuel_tanks_site_idx ON fuel_tanks (tenant_id, site_id) WHERE deleted_at IS NULL;

-- Movimenti di una cisterna: carico (load, gasolio comprato che entra nella cisterna, con il prezzo al litro che
-- inseriscono solo Amministrativo e Manager) o rifornimento di un mezzo (refuel, travaso dalla cisterna al mezzo,
-- con la lettura del contaore per il consumo medio). Il server tiene la giacenza tra 0 e la capacità.
-- Il costo del cantiere è litri × prezzo dei carichi: i rifornimenti spostano gasolio già pagato.
CREATE TABLE fuel_movements (
    id            UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id     UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    tank_id       UUID          NOT NULL REFERENCES fuel_tanks (id),
    site_id       UUID          NOT NULL REFERENCES sites (id),   -- cantiere della cisterna, per i costi
    kind          TEXT          NOT NULL CHECK (kind IN ('load', 'refuel')),
    movement_date DATE          NOT NULL,
    liters        NUMERIC(8, 1) NOT NULL CHECK (liters > 0),
    equipment_id  UUID REFERENCES equipment (id),
    hour_meter    NUMERIC(9, 1) CHECK (hour_meter >= 0),
    supplier      TEXT,
    unit_price    NUMERIC(8, 4) CHECK (unit_price >= 0),
    notes         TEXT,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT fuel_movements_mezzo_ck CHECK ((kind = 'refuel') = (equipment_id IS NOT NULL)),
    CONSTRAINT fuel_movements_carico_ck CHECK (kind = 'load' OR (unit_price IS NULL AND supplier IS NULL)),
    CONSTRAINT fuel_movements_contaore_ck CHECK (kind = 'refuel' OR hour_meter IS NULL)
);
CALL add_sync_columns('fuel_movements');
CALL enable_tenant_rls('fuel_movements');
CREATE INDEX fuel_movements_tank_idx ON fuel_movements (tenant_id, tank_id) WHERE deleted_at IS NULL;
CREATE INDEX fuel_movements_site_idx ON fuel_movements (tenant_id, site_id, movement_date) WHERE deleted_at IS NULL;
