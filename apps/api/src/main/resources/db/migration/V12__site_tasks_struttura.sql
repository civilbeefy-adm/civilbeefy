-- ---------------------------------------------------------------------
-- Gantt, struttura (voce 1.10b della roadmap, docs/moduli/gantt.md): sottoattività, milestone, collegamenti
-- tipizzati con ritardo, colore e responsabile.
-- ---------------------------------------------------------------------

-- Solo colonne nuove e nullable/con valore predefinito: la versione precedente dell'API continua a funzionare
-- durante il rilascio (ADR 0036). `depends_on` (elenco di id, solo fine-inizio) resta dov'è e non è più letta né
-- scritta da questa versione; si rimuove con una migrazione successiva, quando nessuna versione la usa più.
ALTER TABLE site_tasks
    ADD COLUMN parent_id    UUID REFERENCES site_tasks (id),
    ADD COLUMN milestone    BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN color        TEXT,
    ADD COLUMN assignee     TEXT,
    -- Collegamenti dalle attività precedenti: [{"id": "<uuid>", "type": "FS|SS|FF|SF", "lag": <giorni>}].
    ADD COLUMN links        JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Le dipendenze già salvate (fine-inizio, senza ritardo) diventano collegamenti.
UPDATE site_tasks
SET links = COALESCE((SELECT jsonb_agg(jsonb_build_object('id', d, 'type', 'FS', 'lag', 0))
                      FROM jsonb_array_elements_text(depends_on) AS d), '[]'::jsonb)
WHERE jsonb_array_length(depends_on) > 0;

ALTER TABLE site_tasks ADD CONSTRAINT site_tasks_milestone_giorno CHECK (NOT milestone OR start_date = end_date);
ALTER TABLE site_tasks ADD CONSTRAINT site_tasks_parent_diverso CHECK (parent_id IS NULL OR parent_id <> id);

CREATE INDEX site_tasks_parent_idx ON site_tasks (tenant_id, parent_id) WHERE deleted_at IS NULL AND parent_id IS NOT NULL;
