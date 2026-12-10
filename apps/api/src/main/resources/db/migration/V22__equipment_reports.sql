-- ---------------------------------------------------------------------
-- Attrezzature: segnalazioni di guasti, manutenzioni e interventi (voce 1.16b, docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- Una segnalazione su un'attrezzatura in un cantiere. La apre chi lavora in cantiere (anche operaio e caposquadra),
-- la prende in carico e la chiude con l'esito chi gestisce le segnalazioni (capocantiere, manager). Un guasto aperto
-- mette l'attrezzatura in 'fault'; la chiusura scrive condition_after sull'attrezzatura. Le foto sono allegati con
-- entity_type = 'equipment_reports'.
CREATE TABLE equipment_reports (
    id               UUID PRIMARY KEY,                                -- UUID v7 dal client
    tenant_id        UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    equipment_id     UUID           NOT NULL REFERENCES equipment (id),
    site_id          UUID REFERENCES sites (id),
    kind             TEXT           NOT NULL DEFAULT 'fault'
        CHECK (kind IN ('fault', 'maintenance', 'request')),
    description      TEXT           NOT NULL,
    status           TEXT           NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'taken', 'closed')),
    reported_by      TEXT           NOT NULL,
    reported_by_name TEXT,
    taken_by         TEXT,
    taken_at         TIMESTAMPTZ,
    closed_by        TEXT,
    closed_at        TIMESTAMPTZ,
    outcome          TEXT,
    cost             NUMERIC(14, 2) CHECK (cost >= 0),
    condition_after  TEXT CHECK (condition_after IN ('ok', 'fault', 'maintenance')),
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CALL add_sync_columns('equipment_reports');
CALL enable_tenant_rls('equipment_reports');

CREATE INDEX equipment_reports_status_idx ON equipment_reports (tenant_id, status, created_at) WHERE deleted_at IS NULL;
CREATE INDEX equipment_reports_equipment_idx ON equipment_reports (tenant_id, equipment_id) WHERE deleted_at IS NULL;
