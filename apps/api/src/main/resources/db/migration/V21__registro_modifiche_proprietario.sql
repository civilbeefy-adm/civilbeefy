-- =====================================================================
-- V21 — Il registro delle operazioni della console mostra anche le modifiche fatte dalla Proprietà ai dati della
-- propria azienda (con valori prima e dopo). Il tenant può solo INSERIRE nel registro della propria azienda, e solo
-- questa azione: non legge né altera le voci della console.
-- =====================================================================
CREATE POLICY tenant_insert_profile ON platform_audit FOR INSERT
    WITH CHECK (tenant_id = current_tenant_id() AND action = 'profile.update-by-owner');
