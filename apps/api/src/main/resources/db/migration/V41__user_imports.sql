-- Importazione degli utenti da file in background, con lo storico e l'esito di ogni riga (voce 2.11c).
-- Tabelle tecniche come audit_utenti: non si sincronizzano sui dispositivi (niente add_sync_columns), solo RLS.

-- regole: senza-sync (registro tecnico come audit_utenti: si legge solo online, non va sui dispositivi).
CREATE TABLE user_imports (
    id              UUID PRIMARY KEY,
    tenant_id       UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    file_name       TEXT,
    status          TEXT        NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done')),
    total           INT         NOT NULL,
    created_by      TEXT        NOT NULL,                   -- claim sub di chi ha avviato l'importazione
    created_by_name TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at     TIMESTAMPTZ
);
CREATE INDEX user_imports_tenant_created_idx ON user_imports (tenant_id, created_at DESC);
CALL enable_tenant_rls('user_imports');

-- regole: senza-sync (righe dell'importazione, scritte solo dal server).
CREATE TABLE user_import_rows (
    id           UUID PRIMARY KEY,
    tenant_id    UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    import_id    UUID        NOT NULL REFERENCES user_imports (id) ON DELETE CASCADE,
    position     INT         NOT NULL,
    email        TEXT        NOT NULL,
    first_name   TEXT        NOT NULL,
    last_name    TEXT        NOT NULL,
    roles        TEXT[]      NOT NULL,
    status       TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'created', 'error')),
    error        TEXT,
    user_id      TEXT,
    processed_at TIMESTAMPTZ
);
CREATE INDEX user_import_rows_import_idx ON user_import_rows (tenant_id, import_id, position);
CALL enable_tenant_rls('user_import_rows');
