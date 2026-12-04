-- ---------------------------------------------------------------------
-- Riconciliatore dei modelli di ruolo (ADR 0035, voce 2.8 della roadmap).
-- ---------------------------------------------------------------------

-- Un ruolo standard personalizzato non si modifica mai in silenzio: il riconciliatore lo segnala una sola
-- volta per versione del modello (flagged_template_version) e l'amministratore dell'azienda può ignorare
-- quella versione (ignored_template_version). La template_version resta quella da cui il ruolo è partito,
-- così la differenza con il modello si calcola sempre.
ALTER TABLE tenant_roles
    ADD COLUMN flagged_template_version INTEGER,
    ADD COLUMN ignored_template_version INTEGER;

-- Pulizia dei permessi tolti dal catalogo: il riconciliatore, e solo lui, può cancellare le righe di
-- tenant_role_permissions. Nessuna policy di DELETE su tenant_roles (i ruoli standard non si cancellano) né
-- su user_roles.
CREATE POLICY riconciliatore_delete ON tenant_role_permissions FOR DELETE
    USING (current_setting('app.worker', true) = 'riconciliatore-ruoli');

-- Azione di registro per la pulizia (non è un aggiornamento di modello).
ALTER TABLE audit_ruoli DROP CONSTRAINT audit_ruoli_action_check;
ALTER TABLE audit_ruoli ADD CONSTRAINT audit_ruoli_action_check CHECK (action IN (
    'role.create', 'role.update', 'role.delete', 'role.assign', 'role.unassign', 'template.upgrade',
    'template.flagged', 'template.apply', 'template.ignore', 'catalog.cleanup', 'bootstrap'));
