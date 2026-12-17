-- =====================================================================
-- V40 — Loghi dell'azienda (voce 1.15b, ADR 0056 punto 7): la Proprietà carica un logo verticale e uno orizzontale.
--
-- I file stanno nell'archivio S3 degli allegati (chiave <tenant>/azienda/logo-<tipo>/<id>); qui solo le chiavi.
-- tenant_profiles ha già RLS e le policy del tenant (V20): SELECT e UPDATE sulla propria riga.
-- =====================================================================

ALTER TABLE tenant_profiles
    ADD COLUMN logo_vertical_key   TEXT,
    ADD COLUMN logo_horizontal_key TEXT;
