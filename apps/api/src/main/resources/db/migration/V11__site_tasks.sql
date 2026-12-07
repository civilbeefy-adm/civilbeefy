-- ---------------------------------------------------------------------
-- Gantt del cantiere: attività del cronoprogramma (voce 1.10 della roadmap, docs/moduli/gantt.md).
-- ---------------------------------------------------------------------

-- Un'attività appartiene a un cantiere (sites). Le dipendenze (fine-inizio) sono l'elenco degli id delle
-- attività precedenti: piccolo e sempre letto insieme all'attività, quindi in una colonna JSONB validata dall'API.
CREATE TABLE site_tasks (
    id          UUID PRIMARY KEY,                                  -- UUID v7 dal client
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id     UUID        NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    name        TEXT        NOT NULL,
    start_date  DATE        NOT NULL,
    end_date    DATE        NOT NULL,
    progress    INTEGER     NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    depends_on  JSONB       NOT NULL DEFAULT '[]'::jsonb,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);
CALL add_sync_columns('site_tasks');
CALL enable_tenant_rls('site_tasks');

-- Elenco delle attività di un cantiere in ordine di inizio: parziale, i tombstone non lo appesantiscono.
CREATE INDEX site_tasks_site_idx ON site_tasks (tenant_id, site_id, start_date) WHERE deleted_at IS NULL;
