-- =====================================================================
-- V20 — Il ruolo Proprietà vede e modifica i dati anagrafici della propria azienda (permesso company:manage).
--
-- tenant_profiles resta nascosta alle altre aziende: ogni tenant vede e aggiorna SOLO la propria riga (niente
-- INSERT né DELETE: la riga la crea la console alla creazione dell'azienda).
-- platform_notifications: avvisi per la console, scritti dal tenant quando un utente dell'azienda cambia i propri dati
-- (il tenant può solo inserire la riga che lo riguarda) e letti/marcati dagli amministratori di piattaforma.
-- =====================================================================

CREATE POLICY tenant_own_read ON tenant_profiles FOR SELECT
    USING (tenant_id = current_tenant_id());
CREATE POLICY tenant_own_update ON tenant_profiles FOR UPDATE
    USING (tenant_id = current_tenant_id())
    WITH CHECK (tenant_id = current_tenant_id());

CREATE TABLE platform_notifications (
    id          UUID        PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    type        TEXT        NOT NULL,                  -- es. profile.updated-by-owner
    actor_id    TEXT        NOT NULL,                  -- claim sub dell'utente dell'azienda
    actor_name  TEXT,
    details     JSONB       NOT NULL DEFAULT '{}'::jsonb,   -- {"changes": [{"field", "from", "to"}]}
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at     TIMESTAMPTZ,
    read_by     TEXT
);
CREATE INDEX platform_notifications_created_idx ON platform_notifications (created_at DESC);
CREATE INDEX platform_notifications_unread_idx ON platform_notifications (created_at DESC) WHERE read_at IS NULL;

ALTER TABLE platform_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin ON platform_notifications
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');
CREATE POLICY tenant_insert ON platform_notifications FOR INSERT
    WITH CHECK (tenant_id = current_tenant_id());
