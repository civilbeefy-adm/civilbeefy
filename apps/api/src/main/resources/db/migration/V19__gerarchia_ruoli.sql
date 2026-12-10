-- ---------------------------------------------------------------------
-- Gerarchia dei ruoli dell'azienda (livello 0 = in cima).
--
-- NULL = l'azienda non ha ancora ordinato i ruoli: vale il livello predefinito del modello (ModelliRuolo). Così
-- le aziende esistenti non richiedono una migrazione dei dati (le tabelle hanno la RLS forzata). Più ruoli
-- possono stare allo stesso livello. La gerarchia è organizzativa: non cambia i permessi di nessun ruolo.
-- ---------------------------------------------------------------------
ALTER TABLE tenant_roles
    ADD COLUMN hierarchy_level SMALLINT CHECK (hierarchy_level BETWEEN 0 AND 19);
