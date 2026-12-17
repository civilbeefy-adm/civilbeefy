-- Noleggi a settimana (voce 1.16f, decisione 26 di Alex del 16/12/2026): la tariffa del noleggio può essere al giorno,
-- a settimana o al mese. Il costo si riporta al giorno lavorativo del calendario del cantiere (lo calcola l'API).
ALTER TABLE equipment DROP CONSTRAINT IF EXISTS equipment_rental_rate_unit_check;
ALTER TABLE equipment ADD CONSTRAINT equipment_rental_rate_unit_check
    CHECK (rental_rate_unit IN ('day', 'week', 'month'));
