-- ---------------------------------------------------------------------
-- Attrezzature, ore dei mezzi a settimana o al mese (voce 1.16l della roadmap, punto 19 di docs/moduli/attrezzature.md).
-- Per ogni cantiere si sceglie come si segnano le ore dei mezzi: ogni giorno (come prima), a settimana o al mese. Con
-- settimana o mese l'app divide il totale in parti uguali sui giorni lavorativi del periodo e salva comunque una riga
-- per mezzo e giorno in equipment_hours: questa tabella contiene solo la scelta.
-- Una riga per cantiere (l'id è quello del cantiere, così il PUT è idempotente), come site_calendars. Senza riga vale
-- «ogni giorno».
-- ---------------------------------------------------------------------
CREATE TABLE equipment_hours_settings (
    id          UUID PRIMARY KEY,                           -- = id del cantiere
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id     UUID        NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    mode        TEXT        NOT NULL DEFAULT 'daily' CHECK (mode IN ('daily', 'weekly', 'monthly')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (id = site_id)
);
CALL add_sync_columns('equipment_hours_settings');
CALL enable_tenant_rls('equipment_hours_settings');
