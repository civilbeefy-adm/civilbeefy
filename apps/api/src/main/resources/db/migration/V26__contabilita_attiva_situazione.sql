-- ---------------------------------------------------------------------
-- Contabilità attiva (voce 1.17c) e situazione cantiere «a tutto il…» (voce 1.17d).
-- Scheda: docs/moduli/contabilita.md. Scelte: ADR 0050.
-- ---------------------------------------------------------------------

-- Documenti della contabilità attiva verso il committente. kind: sal, invoice (fattura), economy_list (lista in
-- economia, collegata a un SAL dello stesso cantiere: il suo importo si somma al SAL), settlement (accordo bonario, che
-- chiude una o più riserve), reserve (riserva: requested_amount è l'importo richiesto). collected/collected_on: incasso
-- (SAL, fatture, accordi). settled_reserves: id delle riserve chiuse dall'accordo; settled_amount: quanto chiedevano,
-- calcolato dal server al salvataggio.
CREATE TABLE active_documents (
    id                UUID PRIMARY KEY,                                  -- UUID v7 dal client
    tenant_id         UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id           UUID           NOT NULL REFERENCES sites (id),
    kind              TEXT           NOT NULL
        CHECK (kind IN ('sal', 'invoice', 'economy_list', 'settlement', 'reserve')),
    number            TEXT           NOT NULL,
    doc_date          DATE           NOT NULL,
    amount            NUMERIC(14, 2) NOT NULL DEFAULT 0,
    vat_rate          NUMERIC(5, 2)  CHECK (vat_rate BETWEEN 0 AND 100),
    description       TEXT,
    client            TEXT,
    sal_id            UUID REFERENCES active_documents (id),
    due_date          DATE,
    collected         BOOLEAN        NOT NULL DEFAULT false,
    collected_on      DATE,
    requested_amount  NUMERIC(14, 2) CHECK (requested_amount >= 0),
    settled_reserves  JSONB          NOT NULL DEFAULT '[]'::jsonb,
    settled_amount    NUMERIC(14, 2),
    created_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CHECK (kind <> 'economy_list' OR sal_id IS NOT NULL),
    CHECK (collected = (collected_on IS NOT NULL)),
    CHECK (NOT collected OR kind IN ('sal', 'invoice', 'settlement'))
);
CALL add_sync_columns('active_documents');
CALL enable_tenant_rls('active_documents');

CREATE INDEX active_documents_site_idx ON active_documents (tenant_id, site_id, doc_date) WHERE deleted_at IS NULL;
CREATE INDEX active_documents_sal_idx ON active_documents (tenant_id, sal_id) WHERE sal_id IS NOT NULL;
CREATE INDEX active_documents_tenant_id_idx ON active_documents (tenant_id);

-- Situazione del cantiere «a tutto il…». I numeri automatici (A1 SAL attivi, A4 accordi bonari, P1 costi industriali)
-- si calcolano dal vivo finché è in bozza; alla conferma (lucchetto) il server li fotografa in snapshot, così la
-- situazione confermata non cambia più. overhead_periods: [{label, toYear, pct}] (vuoto = SG % del cantiere).
-- item_ids: {"a1": uuid, ...} id delle voci, per appendere allegati alla voce intera.
CREATE TABLE site_statements (
    id                 UUID PRIMARY KEY,                                 -- UUID v7 dal client
    tenant_id          UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id            UUID           NOT NULL REFERENCES sites (id),
    as_of              DATE           NOT NULL,
    company_share_pct  NUMERIC(5, 2)  NOT NULL DEFAULT 100 CHECK (company_share_pct > 0 AND company_share_pct <= 100),
    variations         NUMERIC(14, 2) NOT NULL DEFAULT 0,
    advance            NUMERIC(14, 2) NOT NULL DEFAULT 0,
    overhead_periods   JSONB          NOT NULL DEFAULT '[]'::jsonb,
    bid_profit         NUMERIC(14, 2),
    item_ids           JSONB          NOT NULL DEFAULT '{}'::jsonb,
    status             TEXT           NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
    confirmed_by       TEXT,
    confirmed_at       TIMESTAMPTZ,
    snapshot           JSONB,
    log                JSONB          NOT NULL DEFAULT '[]'::jsonb,
    created_at         TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CHECK (status = 'draft' OR snapshot IS NOT NULL)
);
CALL add_sync_columns('site_statements');
CALL enable_tenant_rls('site_statements');

CREATE INDEX site_statements_site_idx ON site_statements (tenant_id, site_id, as_of) WHERE deleted_at IS NULL;
CREATE INDEX site_statements_tenant_id_idx ON site_statements (tenant_id);

-- Righe scritte a mano della situazione. Righe figlie: si riscrivono con la situazione, ma l'id viene dal client e
-- resta lo stesso (serve agli allegati della riga). estimate_state: estimate (stima), provisional, final.
-- regole: senza-sync (le righe a mano si riscrivono insieme alla situazione, che ha le colonne di sincronizzazione).
CREATE TABLE site_statement_rows (
    id              UUID PRIMARY KEY,
    tenant_id       UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    statement_id    UUID           NOT NULL REFERENCES site_statements (id) ON DELETE CASCADE,
    section         TEXT           NOT NULL
        CHECK (section IN ('a2', 'a3', 'a4', 'a5', 'p1e1', 'p1e2', 'p2', 'p3', 'p4')),
    description     TEXT           NOT NULL,
    amount          NUMERIC(14, 2) NOT NULL,
    supplier        TEXT,
    invoice_number  TEXT,
    invoice_date    DATE,
    cost_type       TEXT,
    competence      TEXT,
    estimate_state  TEXT CHECK (estimate_state IN ('estimate', 'provisional', 'final')),
    quantity_a      NUMERIC(14, 3),
    quantity_b      NUMERIC(14, 3),
    days            NUMERIC(10, 2),
    daily_rate      NUMERIC(14, 2),
    note            TEXT,
    position        INTEGER        NOT NULL DEFAULT 0
);
CALL enable_tenant_rls('site_statement_rows');
CREATE INDEX site_statement_rows_statement_idx ON site_statement_rows (tenant_id, statement_id);
