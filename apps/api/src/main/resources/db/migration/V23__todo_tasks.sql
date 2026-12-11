-- ---------------------------------------------------------------------
-- Rapportini: lista da fare (voce 1.13c, docs/moduli/rapportini.md, ADR 0047).
-- ---------------------------------------------------------------------

-- Un compito di cantiere per un giorno. Il capocantiere lo assegna a persone e squadre (stage 'assigned'); il Manager
-- lo prepara e lo manda al capocantiere (stage 'to_site_manager'), che lo gira alle squadre creando un compito nuovo
-- con forwarded_from. assignee_workers e assignee_teams sono elenchi di id di workers (la squadra è l'id del
-- caposquadra), equipment_ids di attrezzature: elenchi piccoli, sempre letti con il compito, validati dall'API.
-- Il nome non è "tasks": site_tasks sono le attività del Gantt. Le foto sono allegati con entity_type = 'todo_tasks'.
CREATE TABLE todo_tasks (
    id                UUID PRIMARY KEY,                                -- UUID v7 dal client
    tenant_id         UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id           UUID          NOT NULL REFERENCES sites (id),
    title             TEXT          NOT NULL,
    details           TEXT,
    due_date          DATE          NOT NULL,
    latitude          NUMERIC(9, 6) CHECK (latitude BETWEEN -90 AND 90),
    longitude         NUMERIC(9, 6) CHECK (longitude BETWEEN -180 AND 180),
    assignee_workers  JSONB         NOT NULL DEFAULT '[]'::jsonb,
    assignee_teams    JSONB         NOT NULL DEFAULT '[]'::jsonb,
    equipment_ids     JSONB         NOT NULL DEFAULT '[]'::jsonb,
    stage             TEXT          NOT NULL DEFAULT 'assigned' CHECK (stage IN ('to_site_manager', 'assigned')),
    status            TEXT          NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
    done_by           TEXT,
    done_at           TIMESTAMPTZ,
    forwarded_from    UUID REFERENCES todo_tasks (id),
    created_by_name   TEXT,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('todo_tasks');
CALL enable_tenant_rls('todo_tasks');

CREATE INDEX todo_tasks_site_date_idx ON todo_tasks (tenant_id, site_id, due_date) WHERE deleted_at IS NULL;

-- L'esito di un compito mandato da chi lavora, insieme alle ore: una riga per compito e persona (per i compiti di
-- squadra la persona è il caposquadra), così due telefoni offline non si sovrascrivono. Le foto sono allegati con
-- entity_type = 'todo_task_outcomes'.
CREATE TABLE todo_task_outcomes (
    id          UUID PRIMARY KEY,
    tenant_id   UUID         NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    task_id     UUID         NOT NULL REFERENCES todo_tasks (id),
    worker_id   UUID         NOT NULL REFERENCES workers (id),
    done        BOOLEAN      NOT NULL,
    note        TEXT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CALL add_sync_columns('todo_task_outcomes');
CALL enable_tenant_rls('todo_task_outcomes');

CREATE UNIQUE INDEX todo_task_outcomes_uq ON todo_task_outcomes (tenant_id, task_id, worker_id)
    WHERE deleted_at IS NULL;
CREATE INDEX todo_tasks_tenant_id_idx ON todo_tasks (tenant_id);
CREATE INDEX todo_task_outcomes_tenant_id_idx ON todo_task_outcomes (tenant_id);
