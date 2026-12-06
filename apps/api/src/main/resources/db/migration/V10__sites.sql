-- ---------------------------------------------------------------------
-- Cantieri e nomine (voce 1.9 della roadmap, docs/moduli/cantieri.md).
-- ---------------------------------------------------------------------

-- Anagrafica, soglie del semaforo, nomine e contatti esterni di un cantiere. Le nomine e i contatti sono elenchi
-- piccoli e sempre letti insieme al cantiere: stanno in colonne JSONB, validate dall'API. manager_id è il claim
-- sub del responsabile: per i ruoli con ambito «assegnati» il cantiere è visibile solo a lui (AmbitoCantieri).
CREATE TABLE sites (
    id                UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id         UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    code              TEXT          NOT NULL,
    name              TEXT          NOT NULL,
    client            TEXT,
    cig               TEXT,
    cup               TEXT,
    address           TEXT,
    amount            NUMERIC(14, 2) NOT NULL DEFAULT 0,
    bid_cost          NUMERIC(14, 2) NOT NULL DEFAULT 0,
    delivery_date     DATE,
    end_date          DATE,
    status            TEXT          NOT NULL DEFAULT 'running'
        CHECK (status IN ('running', 'suspended', 'closed')),
    progress          INTEGER       NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    manager_id        TEXT,
    costs_manual      NUMERIC(14, 2) NOT NULL DEFAULT 0,
    invoiced_manual   NUMERIC(14, 2) NOT NULL DEFAULT 0,
    collected_manual  NUMERIC(14, 2) NOT NULL DEFAULT 0,
    thresholds        JSONB         NOT NULL DEFAULT '{}'::jsonb,
    appointments      JSONB         NOT NULL DEFAULT '{}'::jsonb,
    contacts          JSONB         NOT NULL DEFAULT '[]'::jsonb,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('sites');
CALL enable_tenant_rls('sites');

-- Elenco ordinato per codice e unicità del codice tra i cantieri attivi: un cantiere cancellato non lo blocca.
CREATE UNIQUE INDEX sites_code_uq ON sites (tenant_id, code) WHERE deleted_at IS NULL;
CREATE INDEX sites_manager_idx ON sites (tenant_id, manager_id) WHERE deleted_at IS NULL;
