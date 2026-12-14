-- ---------------------------------------------------------------------
-- Maestranze, elenco personale: da quando e fino a quando la persona è impegnata sul cantiere
-- (voce 1.12a, estensione; «In cantiere dal» della 1.12i è anticipato qui). Docs: docs/moduli/maestranze.md.
-- ---------------------------------------------------------------------
-- Facoltative: restano vuote se la persona è disponibile. Una data scaduta non rilascia la persona da sola.
ALTER TABLE workers
    ADD COLUMN site_from  DATE,
    ADD COLUMN site_until DATE,
    ADD CONSTRAINT workers_site_dates_ck CHECK (site_until IS NULL OR site_from IS NULL OR site_until >= site_from);
