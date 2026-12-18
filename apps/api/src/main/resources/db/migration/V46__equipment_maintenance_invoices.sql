-- ---------------------------------------------------------------------
-- Fatture di manutenzione dei mezzi (voce 1.16e della roadmap, docs/moduli/fornitori.md, decisioni 5 e 9–12).
-- ---------------------------------------------------------------------

-- Una fattura di un'officina o di un fornitore, caricata dall'ufficio (voce «Fatture manutenzioni»). Le righe stanno
-- in una colonna JSONB validata dall'API, come quelle dei DDT: una riga per mezzo (equipmentId), con il tipo di
-- intervento, cosa è stato fatto, l'imponibile e, se la fattura chiude un guasto segnalato dal cantiere, la
-- segnalazione (reportId). Si scrivono sempre insieme alla fattura. È un costo dell'impresa, non di un cantiere
-- (decisione 5): nessun site_id. Il PDF o la foto della fattura sono allegati
-- (entity_type = equipment_maintenance_invoices).
CREATE TABLE equipment_maintenance_invoices (
    id              UUID PRIMARY KEY,                                 -- UUID v7 dal client
    tenant_id       UUID          NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    supplier_name   TEXT          NOT NULL,
    invoice_number  TEXT,
    invoice_date    DATE          NOT NULL,
    lines           JSONB         NOT NULL DEFAULT '[]'::jsonb,
    notes           TEXT,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CALL add_sync_columns('equipment_maintenance_invoices');
CALL enable_tenant_rls('equipment_maintenance_invoices');

CREATE INDEX equipment_maintenance_invoices_tenant_id_idx ON equipment_maintenance_invoices (tenant_id);
CREATE INDEX equipment_maintenance_invoices_date_idx ON equipment_maintenance_invoices (tenant_id, invoice_date DESC)
    WHERE deleted_at IS NULL;
-- Le fatture di un mezzo, per la riga «Manutenzioni» della sua scheda.
CREATE INDEX equipment_maintenance_invoices_lines_idx ON equipment_maintenance_invoices USING gin (lines jsonb_path_ops)
    WHERE deleted_at IS NULL;
