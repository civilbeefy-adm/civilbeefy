-- =====================================================================
-- V4 — Dashboard clienti (console di piattaforma, docs/moduli/dashboard-clienti.md)
--
-- Costi dell'attività inseriti a mano. Tabella visibile SOLO alla piattaforma
-- (app.worker = 'platform-admin'): nessuna policy per le aziende. Chiave esterna solo verso tenants.
-- Eliminando un'azienda i suoi costi restano e diventano generali (SET NULL): i totali storici non cambiano.
-- =====================================================================

CREATE TABLE platform_costs (
    id           UUID          PRIMARY KEY,
    incurred_on  DATE          NOT NULL,
    amount_eur   NUMERIC(12, 2) NOT NULL CHECK (amount_eur > 0),
    category     TEXT          NOT NULL,
    description  TEXT,
    tenant_id    UUID          REFERENCES tenants (id) ON DELETE SET NULL,  -- vuoto = costo generale
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by   TEXT          NOT NULL,
    updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_by   TEXT          NOT NULL
);
CREATE INDEX platform_costs_incurred_on_idx ON platform_costs (incurred_on DESC, id);
CREATE INDEX platform_costs_tenant_idx ON platform_costs (tenant_id, incurred_on DESC) WHERE tenant_id IS NOT NULL;

ALTER TABLE platform_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_costs FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin ON platform_costs
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');

-- Il registro della console deve poter annotare anche le operazioni che non riguardano
-- un'azienda (costi generali, esportazioni).
ALTER TABLE platform_audit ALTER COLUMN tenant_id DROP NOT NULL;
