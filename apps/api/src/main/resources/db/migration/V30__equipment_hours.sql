-- ---------------------------------------------------------------------
-- Attrezzature: ore delle macchine (voce 1.16c, docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- Ore lavorate da un mezzo in un giorno su un cantiere. Le segna chi compila il rapportino (source = 'report') o chi
-- tiene il registro delle ore nelle Attrezzature (source = 'register'): una sola riga per mezzo e giorno, così le due
-- strade non contano due volte le stesse ore. Il costo (ore × equipment.hourly_cost) lo calcola la Contabilità, solo
-- per i mezzi di proprietà: i noleggi restano a canone.
CREATE TABLE equipment_hours (
    id           UUID PRIMARY KEY,                                -- UUID v7 dal client
    tenant_id    UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    equipment_id UUID          NOT NULL REFERENCES equipment (id),
    site_id      UUID          NOT NULL REFERENCES sites (id),
    work_date    DATE          NOT NULL,
    hours        NUMERIC(4, 2) NOT NULL CHECK (hours > 0 AND hours <= 24),
    source       TEXT          NOT NULL DEFAULT 'register' CHECK (source IN ('report', 'register')),
    notes        TEXT,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('equipment_hours');
CALL enable_tenant_rls('equipment_hours');

CREATE UNIQUE INDEX equipment_hours_giorno_uq ON equipment_hours (tenant_id, equipment_id, work_date)
    WHERE deleted_at IS NULL;
CREATE INDEX equipment_hours_site_idx ON equipment_hours (tenant_id, site_id, work_date) WHERE deleted_at IS NULL;
