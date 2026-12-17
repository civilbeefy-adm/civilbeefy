-- ---------------------------------------------------------------------
-- Maestranze, meteo della giornata indicato dall'operaio (voce 1.12u, docs/moduli/maestranze.md).
-- ---------------------------------------------------------------------

-- Uno per persona e giorno, scelto insieme alle ore e inviato con loro (decisione del 17/12/2026: non uno per
-- cantiere). Facoltativo; stessi valori del meteo del rapportino (V17), che resta un dato a parte.
ALTER TABLE work_hours
    ADD COLUMN worker_weather TEXT CHECK (worker_weather IN ('sunny', 'cloudy', 'rain', 'snow', 'wind', 'fog'));
