-- ---------------------------------------------------------------------
-- Rapportino al telefono, motivo dell'assenza (voce 4.5b, docs/moduli/rapportini.md).
-- ---------------------------------------------------------------------

-- Scelto dal capocantiere per chi ha 0 ore quel giorno: ferie, malattia, permesso, altro cantiere. Facoltativo; la
-- tabella ha già tenant_id, RLS e colonne di sincronizzazione (V16): la colonna le eredita.
ALTER TABLE work_hours
    ADD COLUMN absence_reason TEXT CHECK (absence_reason IN ('holiday', 'sick', 'leave', 'other_site'));
