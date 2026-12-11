-- ---------------------------------------------------------------------
-- Contabilità: costi industriali (voce 1.17a) e contabilità passiva, SAL dei subappaltatori (voce 1.17b).
-- Scheda: docs/moduli/contabilita.md. Scelte: ADR 0049.
-- ---------------------------------------------------------------------

-- Dati del contratto usati dalla Contabilità, per cantiere (committente, importo e costo da gara restano quelli già
-- presenti nella scheda cantiere). Facoltativi: senza, spese generali e utile valgono zero e i SAL non hanno scadenza.
ALTER TABLE sites
    ADD COLUMN overhead_pct NUMERIC(5, 2) CHECK (overhead_pct BETWEEN 0 AND 100),
    ADD COLUMN profit_pct   NUMERIC(5, 2) CHECK (profit_pct BETWEEN 0 AND 100),
    ADD COLUMN payment_days INTEGER       CHECK (payment_days BETWEEN 0 AND 3650);

-- Costi del cantiere scritti a mano (o caricati dal modello Excel): si sommano a quelli calcolati da ore, DDT,
-- attrezzature e SAL. category: labour, subcontract, materials, equipment, other.
CREATE TABLE site_costs (
    id           UUID PRIMARY KEY,                                   -- UUID v7 dal client
    tenant_id    UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id      UUID           NOT NULL REFERENCES sites (id),
    category     TEXT           NOT NULL
        CHECK (category IN ('labour', 'subcontract', 'materials', 'equipment', 'other')),
    description  TEXT           NOT NULL,
    amount       NUMERIC(14, 2) NOT NULL,
    cost_date    DATE           NOT NULL,
    wbs_task_id  UUID REFERENCES site_tasks (id),
    created_at   TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CALL add_sync_columns('site_costs');
CALL enable_tenant_rls('site_costs');

CREATE INDEX site_costs_site_idx ON site_costs (tenant_id, site_id, cost_date) WHERE deleted_at IS NULL;
CREATE INDEX site_costs_tenant_id_idx ON site_costs (tenant_id);

-- SAL di un subappaltatore. company_name: ditta dell'elenco «Subappalto e cottimo» oppure scritta a mano.
-- progressive_amount: importo progressivo a tutto il SAL; amount: importo di questo SAL (proposto dall'app come
-- progressivo meno il precedente della stessa ditta, modificabile). status confirmed = lucchetto: solo i SAL confermati
-- entrano nei costi, e un SAL confermato non si modifica né si cancella finché non lo si sblocca.
CREATE TABLE subcontract_sals (
    id                  UUID PRIMARY KEY,                            -- UUID v7 dal client
    tenant_id           UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id             UUID           NOT NULL REFERENCES sites (id),
    company_name        TEXT           NOT NULL,
    number              INTEGER        NOT NULL CHECK (number >= 1),
    sal_date            DATE           NOT NULL,
    progressive_amount  NUMERIC(14, 2) CHECK (progressive_amount >= 0),
    amount              NUMERIC(14, 2) NOT NULL,
    retention           NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (retention >= 0),
    description         TEXT,
    supply_and_install  BOOLEAN        NOT NULL DEFAULT false,
    status              TEXT           NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
    confirmed_by        TEXT,
    confirmed_at        TIMESTAMPTZ,
    paid_on             DATE,
    log                 JSONB          NOT NULL DEFAULT '[]'::jsonb,
    created_at          TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CHECK (status = 'confirmed' OR paid_on IS NULL)
);
CALL add_sync_columns('subcontract_sals');
CALL enable_tenant_rls('subcontract_sals');

CREATE INDEX subcontract_sals_site_idx ON subcontract_sals (tenant_id, site_id, company_name, number)
    WHERE deleted_at IS NULL;
CREATE INDEX subcontract_sals_tenant_id_idx ON subcontract_sals (tenant_id);

-- Ripartizione dell'importo del SAL sulle attività della WBS. Righe figlie: si riscrivono con il SAL.
-- regole: senza-sync (le righe figlie dei SAL si riscrivono insieme al SAL, che ha le colonne di sincronizzazione).
CREATE TABLE subcontract_sal_splits (
    id           UUID PRIMARY KEY,
    tenant_id    UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    sal_id       UUID           NOT NULL REFERENCES subcontract_sals (id) ON DELETE CASCADE,
    wbs_task_id  UUID           NOT NULL REFERENCES site_tasks (id),
    amount       NUMERIC(14, 2) NOT NULL,
    position     INTEGER        NOT NULL DEFAULT 0
);
CALL enable_tenant_rls('subcontract_sal_splits');
CREATE INDEX subcontract_sal_splits_sal_idx ON subcontract_sal_splits (tenant_id, sal_id);

-- SAL di fornitura e posa: i DDT compresi (delivery_note_id, che non contano più nei materiali) e le voci di posa
-- (description e amount, senza DDT). Righe figlie: si riscrivono con il SAL.
CREATE TABLE subcontract_sal_delivery_notes (
    id                UUID PRIMARY KEY,
    tenant_id         UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    sal_id            UUID           NOT NULL REFERENCES subcontract_sals (id) ON DELETE CASCADE,
    delivery_note_id  UUID REFERENCES delivery_notes (id),
    description       TEXT,
    amount            NUMERIC(14, 2),
    position          INTEGER        NOT NULL DEFAULT 0,
    CHECK (delivery_note_id IS NOT NULL OR (description IS NOT NULL AND amount IS NOT NULL))
);
CALL enable_tenant_rls('subcontract_sal_delivery_notes');
CREATE INDEX subcontract_sal_dn_sal_idx ON subcontract_sal_delivery_notes (tenant_id, sal_id);
CREATE INDEX subcontract_sal_dn_note_idx ON subcontract_sal_delivery_notes (tenant_id, delivery_note_id)
    WHERE delivery_note_id IS NOT NULL;
