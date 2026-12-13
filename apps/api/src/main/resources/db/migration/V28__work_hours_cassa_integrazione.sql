-- ---------------------------------------------------------------------
-- Maestranze, cassa integrazione proposta da operaio e caposquadra (voce 1.12e, docs/moduli/maestranze.md).
-- ---------------------------------------------------------------------

-- Come per le ore, chi scrive ha campi suoi: worker_cig_* li propone l'operaio (o il caposquadra per lui),
-- cig_hours e cig_reason li scrive il capocantiere. Cassa integrazione effettiva = quella del capocantiere se
-- l'ha scritta, altrimenti la proposta dell'operaio; se le due sono diverse la cella va in giallo.
-- Per distinguere «il capocantiere non l'ha toccata» da «ha scritto 0», cig_hours diventa facoltativa: gli zeri
-- già salvati (il valore predefinito di V16, mai una scelta) tornano vuoti; le ore già segnate senza motivo
-- prendono «altro», così la riga si può riconfermare senza sceglierlo.
-- Le ore di cassa integrazione restano senza costo; sono separate dalle ore lavorate, così un costo orario
-- (in una revisione vicina) si moltiplicherà direttamente per quelle effettive.
ALTER TABLE work_hours
    ALTER COLUMN cig_hours DROP NOT NULL,
    ALTER COLUMN cig_hours DROP DEFAULT,
    ADD COLUMN cig_reason        TEXT CHECK (cig_reason IN ('rain', 'snow_frost', 'wind', 'heat', 'other')),
    ADD COLUMN worker_cig_hours  NUMERIC(4, 2) CHECK (worker_cig_hours BETWEEN 0 AND 24),
    ADD COLUMN worker_cig_reason TEXT CHECK (worker_cig_reason IN ('rain', 'snow_frost', 'wind', 'heat', 'other'));

UPDATE work_hours SET cig_hours = NULL WHERE cig_hours = 0;
UPDATE work_hours SET cig_reason = 'other' WHERE cig_hours > 0;
