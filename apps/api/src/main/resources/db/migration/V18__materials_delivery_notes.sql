-- ---------------------------------------------------------------------
-- Materiali e DDT (voce 1.14a della roadmap, docs/moduli/materiali-ddt.md, ADR 0044).
-- ---------------------------------------------------------------------

-- Elenco materiali, unico per azienda (decisione di Alex dell'8/12/2026): lo stesso materiale si usa in tutti i
-- cantieri; le quantità caricate si leggono per cantiere dai movimenti. unit_cost vuoto = «costo da completare».
CREATE TABLE materials (
    id             UUID PRIMARY KEY,                                   -- UUID v7 dal client (o dal server alla conferma)
    tenant_id      UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    name           TEXT           NOT NULL,
    unit           TEXT           NOT NULL,
    category       TEXT,
    unit_cost      NUMERIC(14, 4) CHECK (unit_cost >= 0),
    supplier_name  TEXT,
    min_stock      NUMERIC(14, 3) CHECK (min_stock >= 0),
    notes          TEXT,
    active         BOOLEAN        NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CALL add_sync_columns('materials');
CALL enable_tenant_rls('materials');

-- Un nome una volta sola (senza distinguere maiuscole) tra i materiali non cancellati; è anche l'ordine dell'elenco.
CREATE UNIQUE INDEX materials_name_uq ON materials (tenant_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX materials_tenant_id_idx ON materials (tenant_id);

-- DDT (documenti di trasporto) di un cantiere. Le righe stanno in una colonna JSONB validata dall'API: si leggono e si
-- scrivono sempre insieme al DDT (una sola scrittura dalla outbox, niente righe a metà) e le quantità per materiale si
-- sommano dai movimenti, non dalle righe. Le foto e i PDF sono allegati (entity_type = delivery_notes).
CREATE TABLE delivery_notes (
    id             UUID PRIMARY KEY,                                   -- UUID v7 dal dispositivo che fotografa
    tenant_id      UUID         NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id        UUID         NOT NULL REFERENCES sites (id),
    supplier_name  TEXT,
    number         TEXT,
    note_date      DATE,
    wbs_task_id    UUID REFERENCES site_tasks (id),                    -- voce WBS del DDT intero (facoltativa)
    status         TEXT         NOT NULL DEFAULT 'to_review' CHECK (status IN ('to_review', 'confirmed')),
    lines          JSONB        NOT NULL DEFAULT '[]'::jsonb,
    notes          TEXT,
    ai_status      TEXT         NOT NULL DEFAULT 'none' CHECK (ai_status IN ('none', 'pending', 'done', 'failed')),
    ai_error       TEXT,
    uploaded_by    TEXT         NOT NULL,
    confirmed_by   TEXT,
    confirmed_at   TIMESTAMPTZ,
    modified_by    TEXT,
    modified_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CALL add_sync_columns('delivery_notes');
CALL enable_tenant_rls('delivery_notes');

-- Elenco per cantiere dal più recente, e «i DDT che ho caricato».
CREATE INDEX delivery_notes_site_idx ON delivery_notes (tenant_id, site_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX delivery_notes_uploader_idx ON delivery_notes (tenant_id, uploaded_by, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX delivery_notes_tenant_id_idx ON delivery_notes (tenant_id);

-- Movimenti di magazzino del cantiere. I carichi (in) li scrive solo il server alla conferma di un DDT: modificare un
-- DDT confermato cancella i suoi movimenti e li ricrea (regola di Alex, Jorge.md §8 punto 7). Gli scarichi (out)
-- arrivano con la voce 1.14c. wbs_task_id è la voce WBS già risolta (riga → DDT → ultima usata per il materiale).
-- unit_price è il prezzo scritto sulla bolla, se c'è; altrimenti vale il costo della scheda materiale.
CREATE TABLE material_movements (
    id                UUID PRIMARY KEY,
    tenant_id         UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id           UUID           NOT NULL REFERENCES sites (id),
    material_id       UUID           NOT NULL REFERENCES materials (id),
    kind              TEXT           NOT NULL CHECK (kind IN ('in', 'out')),
    quantity          NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
    unit_price        NUMERIC(14, 4) CHECK (unit_price >= 0),
    wbs_task_id       UUID REFERENCES site_tasks (id),
    delivery_note_id  UUID REFERENCES delivery_notes (id),
    movement_date     DATE           NOT NULL,
    note              TEXT,
    created_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CALL add_sync_columns('material_movements');
CALL enable_tenant_rls('material_movements');

CREATE INDEX material_movements_note_idx ON material_movements (tenant_id, delivery_note_id) WHERE deleted_at IS NULL;
CREATE INDEX material_movements_material_idx ON material_movements (tenant_id, material_id, site_id) WHERE deleted_at IS NULL;
CREATE INDEX material_movements_tenant_id_idx ON material_movements (tenant_id);
