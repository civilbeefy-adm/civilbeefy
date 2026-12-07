-- ---------------------------------------------------------------------
-- Gantt, pianificazione (voce 1.10c della roadmap, docs/moduli/gantt.md): ordine manuale delle righe e calendario
-- lavorativo del cantiere.
-- ---------------------------------------------------------------------

-- Ordine tra attività sorelle (stesso padre). A parità vale la data di inizio. Colonna nuova con valore predefinito:
-- compatibile con la versione precedente dell'API durante il rilascio (ADR 0036).
ALTER TABLE site_tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 1000000);

-- Calendario lavorativo di un cantiere: una riga per cantiere (l'id è quello del cantiere, così il PUT è idempotente).
-- Giorni lavorati (ISO: 1 = lunedì … 7 = domenica), festività nazionali sì/no e chiusure (ferie, maltempo):
-- [{"from": "2026-08-10", "to": "2026-08-21", "label": "Ferie"}]. Senza riga vale il calendario predefinito
-- (lunedì-venerdì, festività nazionali).
CREATE TABLE site_calendars (
    id                 UUID PRIMARY KEY,                           -- = id del cantiere
    tenant_id          UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id            UUID        NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    work_days          JSONB       NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
    national_holidays  BOOLEAN     NOT NULL DEFAULT TRUE,
    closures           JSONB       NOT NULL DEFAULT '[]'::jsonb,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (id = site_id)
);
CALL add_sync_columns('site_calendars');
CALL enable_tenant_rls('site_calendars');
