-- ---------------------------------------------------------------------
-- Maestranze, ore del giorno (voci 1.12b-d della roadmap, docs/moduli/maestranze.md).
-- ---------------------------------------------------------------------

-- Una riga per persona, cantiere e giorno. Chi scrive ha campi suoi, così operaio (o caposquadra per lui) e
-- capocantiere non si sovrascrivono mai: worker_* li scrive l'operaio, manager_* e cig_hours il capocantiere.
-- Ore effettive = manager_hours se presenti, altrimenti worker_hours. Dopo la conferma (confirmed_at) l'operaio
-- non modifica più la riga. Le ore di cassa integrazione (cig_hours, 1.12c) sono solo conteggiate, senza costo.
-- L'id lo genera il dispositivo, derivato da persona, cantiere e giorno (stessa riga anche se due dispositivi la
-- creano offline); il servizio unisce comunque per chiave naturale.
CREATE TABLE work_hours (
    id               UUID PRIMARY KEY,
    tenant_id        UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    worker_id        UUID          NOT NULL REFERENCES workers (id),
    site_id          UUID          NOT NULL REFERENCES sites (id),
    work_date        DATE          NOT NULL,
    worker_hours     NUMERIC(4, 2) CHECK (worker_hours BETWEEN 0 AND 24),
    worker_activity  TEXT,
    worker_sent_at   TIMESTAMPTZ,
    manager_hours    NUMERIC(4, 2) CHECK (manager_hours BETWEEN 0 AND 24),
    manager_activity TEXT,
    cig_hours        NUMERIC(4, 2) NOT NULL DEFAULT 0 CHECK (cig_hours BETWEEN 0 AND 24),
    confirmed_by     TEXT,
    confirmed_at     TIMESTAMPTZ,
    entered_by       TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('work_hours');
CALL enable_tenant_rls('work_hours');

-- Una sola riga attiva per persona, cantiere e giorno; tabella del cantiere per giorni; «le mie ore» per persona.
CREATE UNIQUE INDEX work_hours_uq ON work_hours (tenant_id, site_id, worker_id, work_date) WHERE deleted_at IS NULL;
CREATE INDEX work_hours_site_idx ON work_hours (tenant_id, site_id, work_date) WHERE deleted_at IS NULL;
CREATE INDEX work_hours_worker_idx ON work_hours (tenant_id, worker_id, work_date) WHERE deleted_at IS NULL;
