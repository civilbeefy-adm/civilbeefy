-- ---------------------------------------------------------------------
-- Gantt, controllo (voce 1.10d della roadmap, docs/moduli/gantt.md): baseline di un cantiere, cioè la fotografia del
-- piano in un dato momento, da confrontare con le date attuali. Tabella nuova: compatibile con la versione precedente
-- dell'API durante il rilascio (ADR 0036).
-- ---------------------------------------------------------------------
CREATE TABLE site_baselines (
    id          UUID PRIMARY KEY,                                  -- UUID v7 dal client
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id     UUID        NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    name        TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    -- [{"id": "<attività>", "name": "...", "startDate": "2026-01-05", "endDate": "2026-01-30"}], al momento del salvataggio
    tasks       JSONB       NOT NULL DEFAULT '[]'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('site_baselines');
CALL enable_tenant_rls('site_baselines');
CREATE INDEX site_baselines_tenant_site_idx ON site_baselines (tenant_id, site_id, created_at) WHERE deleted_at IS NULL;
