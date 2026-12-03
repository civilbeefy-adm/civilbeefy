-- =====================================================================
-- V4 — Condizioni economiche e pagamenti (console di piattaforma,
--      docs/moduli/condizioni-economiche.md, ADR 0033)
--
-- Tabelle visibili SOLO alla piattaforma (app.worker = 'platform-admin'): nessuna policy per le
-- aziende. DEROGA alla regola «chiavi esterne solo verso tenants» (ADR 0033): lo storico contabile
-- sopravvive all'eliminazione definitiva dell'azienda, quindi tenant_id è un UUID SENZA vincolo e
-- l'integrità la garantisce il servizio. Importi netti in euro; l'IVA è un'aliquota.
-- =====================================================================

-- Condizioni economiche: una riga per periodo di validità. Immutabili (variazione = nuova riga).
CREATE TABLE tenant_pricing (
    id               UUID          PRIMARY KEY,                       -- UUID v7 dal client
    tenant_id        UUID          NOT NULL,
    valid_from       DATE          NOT NULL,
    sale_price       NUMERIC(12,2) CHECK (sale_price >= 0),           -- una tantum, facoltativo
    unit_fee         NUMERIC(12,2) NOT NULL CHECK (unit_fee >= 0),    -- mensile per utente, netta
    vat_rate         NUMERIC(5,2)  NOT NULL DEFAULT 22 CHECK (vat_rate BETWEEN 0 AND 100),
    discount_percent NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
    free_months      INTEGER       NOT NULL DEFAULT 0 CHECK (free_months BETWEEN 0 AND 120),
    due_day          INTEGER       NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 28),
    notes            TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by       TEXT          NOT NULL,
    created_by_name  TEXT,
    CONSTRAINT tenant_pricing_valid_from_uq UNIQUE (tenant_id, valid_from)
);

-- Scadenze mensili. Lo stato di pagamento NON è memorizzato: si calcola dagli incassi.
CREATE TABLE tenant_payment_dues (
    id            UUID          PRIMARY KEY,
    tenant_id     UUID          NOT NULL,
    period_month  DATE          NOT NULL CHECK (extract(day FROM period_month) = 1),
    due_on        DATE          NOT NULL,
    users_billed  INTEGER       NOT NULL CHECK (users_billed >= 0),   -- congelati alla generazione
    amount_net    NUMERIC(12,2) NOT NULL CHECK (amount_net >= 0),
    vat_rate      NUMERIC(5,2)  NOT NULL CHECK (vat_rate BETWEEN 0 AND 100),
    amount_gross  NUMERIC(12,2) NOT NULL CHECK (amount_gross >= 0),
    status        TEXT          NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled')),
    notes         TEXT,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by    TEXT          NOT NULL,                              -- sub dell'amministratore o 'system'
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_by    TEXT          NOT NULL,
    CONSTRAINT tenant_payment_dues_period_uq UNIQUE (tenant_id, period_month)
);
CREATE INDEX tenant_payment_dues_due_on_idx ON tenant_payment_dues (due_on) WHERE status = 'open';

-- Incassi (importo lordo). Un errore si annulla con uno storno: riga di segno opposto con motivo.
CREATE TABLE tenant_payment_receipts (
    id               UUID          PRIMARY KEY,
    due_id           UUID          NOT NULL REFERENCES tenant_payment_dues (id),
    tenant_id        UUID          NOT NULL,
    received_on      DATE          NOT NULL,
    amount           NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
    reverses_id      UUID          REFERENCES tenant_payment_receipts (id),
    method           TEXT          NOT NULL CHECK (method IN ('transfer', 'card', 'cash', 'other')),
    invoice_ref      TEXT,
    notes            TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by       TEXT          NOT NULL,
    created_by_name  TEXT,
    CONSTRAINT tenant_payment_receipts_reversal_chk CHECK ((reverses_id IS NULL) = (amount > 0)),
    CONSTRAINT tenant_payment_receipts_reversal_uq UNIQUE (reverses_id)
);
CREATE INDEX tenant_payment_receipts_due_idx ON tenant_payment_receipts (due_id);
CREATE INDEX tenant_payment_receipts_received_idx ON tenant_payment_receipts (received_on);

-- Stato economico per azienda (soglia di sospensione automatica, voce 1.5b).
CREATE TABLE tenant_billing_state (
    tenant_id          UUID        PRIMARY KEY,
    auto_suspend_days  INTEGER     CHECK (auto_suspend_days > 0),     -- vuoto = nessuna sospensione automatica
    auto_suspended_at  TIMESTAMPTZ,
    reactivated_at     TIMESTAMPTZ
);

-- Dati dell'azienda eliminata, perché lo storico resti leggibile (la riga in tenants non c'è più).
CREATE TABLE tenant_economic_holders (
    tenant_id   UUID        PRIMARY KEY,
    name        TEXT        NOT NULL,
    vat_number  TEXT,
    deleted_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Condizioni e incassi non si modificano né si cancellano: lo garantisce anche il database.
CREATE FUNCTION economia_registro_immutabile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'La tabella % è un registro: non si modifica né si cancella', TG_TABLE_NAME;
END $$;

CREATE TRIGGER tenant_pricing_immutabile BEFORE UPDATE OR DELETE ON tenant_pricing
    FOR EACH ROW EXECUTE FUNCTION economia_registro_immutabile();
CREATE TRIGGER tenant_payment_receipts_immutabile BEFORE UPDATE OR DELETE ON tenant_payment_receipts
    FOR EACH ROW EXECUTE FUNCTION economia_registro_immutabile();

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['tenant_pricing', 'tenant_payment_dues', 'tenant_payment_receipts',
                             'tenant_billing_state', 'tenant_economic_holders'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$CREATE POLICY platform_admin ON %I
            USING (current_setting('app.worker', true) = 'platform-admin')
            WITH CHECK (current_setting('app.worker', true) = 'platform-admin')$p$, t);
    END LOOP;
END $$;
