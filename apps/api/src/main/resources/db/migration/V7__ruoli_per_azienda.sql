-- ---------------------------------------------------------------------
-- Ruoli e permessi configurabili per azienda (ADR 0035, voce 2.2 della roadmap).
--
-- Predisposizione: le tabelle esistono ma nessuna lettura le usa ancora (i permessi continuano a
-- venire dal token, ADR 0025). Il catalogo dei permessi sta nel codice, quindi permission_code non ha
-- chiave esterna. Non sono dati sincronizzati offline: niente add_sync_columns.
-- ---------------------------------------------------------------------

-- Un ruolo dell'azienda: di sistema (tutto il catalogo, calcolato), standard (da un modello nel codice)
-- o personalizzato.
CREATE TABLE tenant_roles (
    id               UUID PRIMARY KEY,
    tenant_id        UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    code             TEXT        NOT NULL CHECK (code ~ '^[a-z0-9-]{2,40}$'),
    label            TEXT        NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
    kind             TEXT        NOT NULL CHECK (kind IN ('system', 'standard', 'custom')),
    template_code    TEXT,
    template_version INTEGER,
    customized       BOOLEAN     NOT NULL DEFAULT false,
    data_scope       TEXT        NOT NULL DEFAULT 'all' CHECK (data_scope IN ('all', 'assigned')),
    version          BIGINT      NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by       TEXT,
    updated_by       TEXT,
    CONSTRAINT tenant_roles_modello_ck CHECK (
        (kind = 'standard' AND template_code IS NOT NULL AND template_version IS NOT NULL)
        OR (kind <> 'standard' AND template_code IS NULL AND template_version IS NULL))
);
CREATE UNIQUE INDEX tenant_roles_code_uq ON tenant_roles (tenant_id, code);
-- Serve alle chiavi esterne composte: un ruolo si può riferire solo dentro la stessa azienda.
CREATE UNIQUE INDEX tenant_roles_tenant_id_id_uq ON tenant_roles (tenant_id, id);
CREATE INDEX tenant_roles_kind_idx ON tenant_roles (tenant_id, kind);

-- Permessi concessi da un ruolo non di sistema (il ruolo di sistema non ha righe).
CREATE TABLE tenant_role_permissions (
    tenant_id       UUID NOT NULL,
    role_id         UUID NOT NULL,
    permission_code TEXT NOT NULL CHECK (permission_code ~ '^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$'),
    PRIMARY KEY (role_id, permission_code),
    FOREIGN KEY (tenant_id, role_id) REFERENCES tenant_roles (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX tenant_role_permissions_tenant_idx ON tenant_role_permissions (tenant_id);

-- Assegnazione utente → ruolo. user_id è il claim sub: l'utente vive nel provider di identità.
CREATE TABLE user_roles (
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    user_id     TEXT        NOT NULL,
    role_id     UUID        NOT NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    assigned_by TEXT,
    PRIMARY KEY (tenant_id, user_id, role_id),
    -- Un ruolo assegnato non si cancella. NO ACTION e non RESTRICT: il controllo avviene a fine istruzione,
    -- così l'eliminazione di un'azienda (cascata su tenant_roles e su user_roles) non viene bloccata.
    FOREIGN KEY (tenant_id, role_id) REFERENCES tenant_roles (tenant_id, id) ON DELETE NO ACTION
);
CREATE INDEX user_roles_role_idx ON user_roles (tenant_id, role_id);

-- Storico delle modifiche ai ruoli, solo in aggiunta. Mai nomi, email, password o IP nei dettagli.
CREATE TABLE audit_ruoli (
    id          UUID PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor       TEXT        NOT NULL,
    source      TEXT        NOT NULL CHECK (source IN ('tenant_admin', 'platform_admin', 'system')),
    action      TEXT        NOT NULL CHECK (action IN ('role.create', 'role.update', 'role.delete', 'role.assign',
                                                       'role.unassign', 'template.upgrade', 'template.flagged',
                                                       'bootstrap')),
    role_code   TEXT,
    target_user TEXT,
    details     JSONB       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_ruoli_tenant_at_idx ON audit_ruoli (tenant_id, at DESC);

-- RLS: isolamento per azienda su tutte e quattro le tabelle.
CALL enable_tenant_rls('tenant_roles');
CALL enable_tenant_rls('tenant_role_permissions');
CALL enable_tenant_rls('user_roles');

-- audit_ruoli è append-only: l'azienda può leggere e aggiungere, mai modificare o cancellare.
ALTER TABLE audit_ruoli ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_ruoli FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_select ON audit_ruoli FOR SELECT
    USING (tenant_id = current_tenant_id());
CREATE POLICY tenant_insert ON audit_ruoli FOR INSERT
    WITH CHECK (tenant_id = current_tenant_id());

-- Console di piattaforma (ADR 0010, ADR 0035 sez. 2): ruoli e assegnazioni sono metadati di accesso, non
-- dati di dominio. Policy dedicata solo su queste tabelle, che si somma a tenant_isolation.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenant_roles', 'tenant_role_permissions', 'user_roles'] LOOP
        EXECUTE format($p$CREATE POLICY platform_admin ON %I
            USING (current_setting('app.worker', true) = 'platform-admin')
            WITH CHECK (current_setting('app.worker', true) = 'platform-admin')$p$, t);
    END LOOP;
END $$;
CREATE POLICY platform_admin_select ON audit_ruoli FOR SELECT
    USING (current_setting('app.worker', true) = 'platform-admin');
CREATE POLICY platform_admin_insert ON audit_ruoli FOR INSERT
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');

-- Riconciliatore dei modelli (voce 2.8): lavora per tutte le aziende ma solo su ruoli e permessi dei
-- ruoli (lettura, inserimento, aggiornamento) e sul registro (inserimento). Nessun accesso a user_roles.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenant_roles', 'tenant_role_permissions'] LOOP
        EXECUTE format($p$CREATE POLICY riconciliatore_select ON %I FOR SELECT
            USING (current_setting('app.worker', true) = 'riconciliatore-ruoli')$p$, t);
        EXECUTE format($p$CREATE POLICY riconciliatore_insert ON %I FOR INSERT
            WITH CHECK (current_setting('app.worker', true) = 'riconciliatore-ruoli')$p$, t);
        EXECUTE format($p$CREATE POLICY riconciliatore_update ON %I FOR UPDATE
            USING (current_setting('app.worker', true) = 'riconciliatore-ruoli')
            WITH CHECK (current_setting('app.worker', true) = 'riconciliatore-ruoli')$p$, t);
    END LOOP;
END $$;
CREATE POLICY riconciliatore_insert ON audit_ruoli FOR INSERT
    WITH CHECK (current_setting('app.worker', true) = 'riconciliatore-ruoli');
