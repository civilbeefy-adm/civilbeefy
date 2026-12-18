-- ---------------------------------------------------------------------
-- Attrezzature: ore del caposquadra da approvare (voce 1.16g, decisioni 20 e 24 di Alex del 16/12/2026,
-- docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- hours è l'ultimo valore scritto (anche una proposta del caposquadra); approved_hours è il valore confermato dal
-- capocantiere (chi ha equipment-hours:approve), l'unico che conta nei costi e nel rapportino. Una riga è «in attesa
-- di conferma» quando approved_hours è NULL o diverso da hours: così una correzione proposta su ore già confermate
-- non toglie dai costi il valore confermato finché il capocantiere non decide.
ALTER TABLE equipment_hours
    ADD COLUMN approved_hours NUMERIC(4, 2) CHECK (approved_hours IS NULL OR (approved_hours > 0 AND approved_hours <= 24)),
    ADD COLUMN approved_by    TEXT,
    ADD COLUMN approved_at    TIMESTAMPTZ;

-- Le ore già segnate prima di questa voce valevano subito: restano confermate.
UPDATE equipment_hours SET approved_hours = hours, approved_at = updated_at, approved_by = updated_by;

-- Numero in cerchio rosso sul menu: ore in attesa per cantiere.
CREATE INDEX equipment_hours_in_attesa_idx ON equipment_hours (tenant_id, site_id)
    WHERE deleted_at IS NULL AND (approved_hours IS NULL OR approved_hours <> hours);
