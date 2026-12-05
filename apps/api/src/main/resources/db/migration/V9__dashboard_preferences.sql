-- ---------------------------------------------------------------------
-- Preferenze della Dashboard per utente (voce 1.8b della roadmap, docs/moduli/dashboard.md).
-- ---------------------------------------------------------------------

-- La disposizione dei blocchi (ordine, visibilità, dimensione) sta sul server, per utente, così è la stessa su
-- PC, telefono e app Android. user_id è il claim sub (TEXT, come app_users e created_by). layout è un JSON
-- con versione e blocchi, validato dall'API (dimensione massima compresa).
CREATE TABLE dashboard_preferences (
    id         UUID PRIMARY KEY,                                -- UUID v7 dal client
    tenant_id  UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    user_id    TEXT        NOT NULL,
    layout     JSONB       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('dashboard_preferences');
CALL enable_tenant_rls('dashboard_preferences');

-- Una sola disposizione attiva per utente; il record cancellato non impedisce di crearne una nuova.
-- Serve anche alla lettura «le mie preferenze» (tenant, utente).
CREATE UNIQUE INDEX dashboard_preferences_utente_uq ON dashboard_preferences (tenant_id, user_id)
    WHERE deleted_at IS NULL;
