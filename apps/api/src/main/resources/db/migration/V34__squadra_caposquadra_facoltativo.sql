-- ---------------------------------------------------------------------
-- Maestranze, squadre (voce 1.12p della roadmap, ADR 0063; modifica il punto 5 di ADR 0060).
-- La squadra nasce senza caposquadra: lo si imposta dopo, dalla tabella dei membri. Finché manca, la squadra esiste
-- (nome, cantiere, membri) ma nessuno la guida: non scrive le ore per i suoi e non si assegnano compiti di squadra.
-- ---------------------------------------------------------------------
ALTER TABLE squadre ALTER COLUMN leader_id DROP NOT NULL;
