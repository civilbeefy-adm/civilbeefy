-- =====================================================================
-- V3 — Contratto (console di piattaforma, docs/moduli/contratto.md)
--
-- Tabelle visibili SOLO alla piattaforma (app.worker = 'platform-admin'): nessuna policy per le
-- aziende. Chiavi esterne solo verso tenants. I file stanno nel bucket S3 dell'amministrazione
-- (ADR 0032), mai nel database: qui solo i metadati.
-- =====================================================================

CREATE TABLE tenant_contracts (
    id          UUID        PRIMARY KEY,                          -- UUID v7 dal client
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    title       TEXT        NOT NULL,
    signed_on   DATE,
    starts_on   DATE,
    ends_on     DATE,                                             -- vuota = a tempo indeterminato
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  TEXT        NOT NULL,                             -- claim sub dell'amministratore
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by  TEXT        NOT NULL,
    CONSTRAINT tenant_contracts_dates_chk CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX tenant_contracts_tenant_idx ON tenant_contracts (tenant_id, signed_on DESC NULLS LAST);

-- Versioni del file di un contratto: la corrente è quella con uploaded_at più recente.
CREATE TABLE tenant_contract_files (
    id                UUID        PRIMARY KEY,
    contract_id       UUID        NOT NULL REFERENCES tenant_contracts (id) ON DELETE CASCADE,
    tenant_id         UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    storage_key       TEXT        NOT NULL,
    file_name         TEXT        NOT NULL,
    mime_type         TEXT,                                       -- dichiarato dal client: solo informativo
    size_bytes        BIGINT      NOT NULL CHECK (size_bytes > 0),
    sha256            TEXT        NOT NULL,
    uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    uploaded_by       TEXT        NOT NULL,
    uploaded_by_name  TEXT
);
CREATE INDEX tenant_contract_files_contract_idx ON tenant_contract_files (contract_id, uploaded_at DESC);
CREATE INDEX tenant_contract_files_tenant_idx ON tenant_contract_files (tenant_id);

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenant_contracts', 'tenant_contract_files'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$CREATE POLICY platform_admin ON %I
            USING (current_setting('app.worker', true) = 'platform-admin')
            WITH CHECK (current_setting('app.worker', true) = 'platform-admin')$p$, t);
    END LOOP;
END $$;
