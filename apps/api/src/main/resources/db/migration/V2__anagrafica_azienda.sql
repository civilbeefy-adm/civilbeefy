-- =====================================================================
-- V2 — Anagrafica azienda (console di piattaforma, docs/moduli/anagrafica-azienda.md)
--
-- Tabelle visibili SOLO alla piattaforma (app.worker = 'platform-admin'): nessuna policy per le
-- aziende. Chiavi esterne solo verso tenants. Il privilegio di civil_beefy_app arriva dai default
-- privileges di V1.
-- =====================================================================

-- Nuovo stato: azienda archiviata (fine rapporto, dati conservati).
ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_status_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_status_check
    CHECK (status IN ('active', 'suspended', 'expired', 'archived'));

-- Profilo fiscale e di contatto: una riga per azienda.
CREATE TABLE tenant_profiles (
    tenant_id    UUID        PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
    vat_number   TEXT        NOT NULL,
    tax_code     TEXT,
    email        TEXT        NOT NULL,
    sdi_code     TEXT,
    pec          TEXT,
    street       TEXT        NOT NULL,
    postal_code  TEXT        NOT NULL,
    city         TEXT        NOT NULL,
    province     TEXT        NOT NULL,
    country      TEXT        NOT NULL,
    notes        TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT tenant_profiles_sdi_or_pec_chk CHECK (sdi_code IS NOT NULL OR pec IS NOT NULL)
);
CREATE UNIQUE INDEX tenant_profiles_vat_number_uq ON tenant_profiles (vat_number);

-- Referenti dell'azienda (persone fisiche): uno solo principale.
CREATE TABLE tenant_contacts (
    id          UUID        PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    first_name  TEXT        NOT NULL,
    last_name   TEXT        NOT NULL,
    email       TEXT        NOT NULL,
    phone       TEXT,
    job_role    TEXT,
    is_primary  BOOLEAN     NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tenant_contacts_tenant_id_idx ON tenant_contacts (tenant_id);
CREATE UNIQUE INDEX tenant_contacts_one_primary_uq ON tenant_contacts (tenant_id) WHERE is_primary;

-- Registro delle eliminazioni definitive: sopravvive alla cancellazione dell'azienda (platform_audit
-- ha ON DELETE CASCADE). Volutamente SENZA chiave esterna e senza altri dati personali.
CREATE TABLE tenant_deletions (
    tenant_id        UUID        PRIMARY KEY,
    name             TEXT        NOT NULL,           -- ragione sociale
    deleted_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_by       TEXT        NOT NULL,           -- claim sub dell'amministratore
    deleted_by_name  TEXT
);

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenant_profiles', 'tenant_contacts', 'tenant_deletions'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$CREATE POLICY platform_admin ON %I
            USING (current_setting('app.worker', true) = 'platform-admin')
            WITH CHECK (current_setting('app.worker', true) = 'platform-admin')$p$, t);
    END LOOP;
END $$;
