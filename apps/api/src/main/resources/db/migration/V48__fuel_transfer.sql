-- ---------------------------------------------------------------------
-- Attrezzature: travaso tra due cisterne dello stesso cantiere (voce 1.16i, punto 21 di docs/moduli/attrezzature.md).
-- ---------------------------------------------------------------------

-- Un travaso è un movimento solo: esce da tank_id ed entra in target_tank_id. Niente mezzo, prezzo né fornitore: il
-- gasolio è già pagato e resta sul cantiere, quindi non cambia i costi (che contano solo i carichi).
ALTER TABLE fuel_movements ADD COLUMN target_tank_id UUID REFERENCES fuel_tanks (id);

ALTER TABLE fuel_movements DROP CONSTRAINT fuel_movements_kind_check;
ALTER TABLE fuel_movements ADD CONSTRAINT fuel_movements_kind_check
    CHECK (kind IN ('load', 'refuel', 'transfer'));
ALTER TABLE fuel_movements ADD CONSTRAINT fuel_movements_travaso_ck
    CHECK ((kind = 'transfer') = (target_tank_id IS NOT NULL) AND target_tank_id IS DISTINCT FROM tank_id);

CREATE INDEX fuel_movements_target_idx ON fuel_movements (tenant_id, target_tank_id)
    WHERE deleted_at IS NULL AND target_tank_id IS NOT NULL;
