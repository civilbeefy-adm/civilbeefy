-- ---------------------------------------------------------------------
-- Fornitori: anagrafica delle aziende (voce 1.18a della roadmap, docs/moduli/fornitori.md).
-- ---------------------------------------------------------------------

-- Aziende scritte a mano nell'Indagine di mercato. L'elenco unico che vede l'utente si calcola unendo queste righe ai
-- nomi delle aziende già presenti negli altri moduli (materiali e DDT, attrezzature, gasolio, maestranze, SAL),
-- abbinati per name_key: gli altri moduli continuano a salvare il nome come testo.
-- name_key è il nome normalizzato dall'API (minuscole, senza accenti, punteggiatura e forma societaria: «Rossi S.r.l.»
-- e «ROSSI SRL» sono la stessa azienda). vat_number: 11 cifre; la cifra di controllo errata è un avviso, non un blocco.
CREATE TABLE suppliers (
    id            UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id     UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    name          TEXT          NOT NULL,
    name_key      TEXT          NOT NULL,
    category      TEXT          NOT NULL DEFAULT 'other'
        CHECK (category IN ('materials', 'rentals', 'subcontract', 'piecework', 'services', 'professionals', 'other')),
    vat_number    TEXT          CHECK (vat_number ~ '^[0-9]{11}$'),
    address       TEXT,
    city          TEXT,
    keywords      TEXT,
    contact_name  TEXT,
    phone         TEXT,
    email         TEXT,
    pec           TEXT,
    website       TEXT,
    rating        SMALLINT      CHECK (rating BETWEEN 0 AND 5),
    notes         TEXT,
    active        BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('suppliers');
CALL enable_tenant_rls('suppliers');

-- Un'azienda una volta sola tra quelle non cancellate: stesso nome normalizzato o stessa partita IVA.
CREATE UNIQUE INDEX suppliers_name_key_uq ON suppliers (tenant_id, name_key) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX suppliers_vat_number_uq ON suppliers (tenant_id, vat_number)
    WHERE deleted_at IS NULL AND vat_number IS NOT NULL;
CREATE INDEX suppliers_tenant_id_idx ON suppliers (tenant_id);
