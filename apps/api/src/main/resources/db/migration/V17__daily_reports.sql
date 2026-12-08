-- ---------------------------------------------------------------------
-- Rapportini, rapportino del giorno (voce 1.13a della roadmap, docs/moduli/rapportini.md).
-- ---------------------------------------------------------------------

-- Un rapportino per cantiere e giorno. I presenti non si salvano finché è aperto: si calcolano dalle ore del giorno
-- (work_hours). Alla chiusura il servizio scrive in snapshot presenti, ore e cassa integrazione di quel momento, così
-- il rapportino chiuso non cambia se dopo si correggono le ore. L'id lo genera il dispositivo da cantiere e giorno
-- (stesso rapportino su due dispositivi offline); il servizio unisce comunque per chiave naturale.
CREATE TABLE daily_reports (
    id            UUID PRIMARY KEY,
    tenant_id     UUID         NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id       UUID         NOT NULL REFERENCES sites (id),
    report_date   DATE         NOT NULL,
    weather       TEXT CHECK (weather IN ('sunny', 'cloudy', 'rain', 'snow', 'wind', 'fog')),
    temperature   NUMERIC(4, 1) CHECK (temperature BETWEEN -40 AND 60),
    weather_note  TEXT,
    notes         TEXT,
    status        TEXT         NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    closed_by     TEXT,
    closed_at     TIMESTAMPTZ,
    snapshot      JSONB,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CALL add_sync_columns('daily_reports');
CALL enable_tenant_rls('daily_reports');

-- Un solo rapportino attivo per cantiere e giorno; archivio del cantiere per giorni.
CREATE UNIQUE INDEX daily_reports_uq ON daily_reports (tenant_id, site_id, report_date) WHERE deleted_at IS NULL;

-- Lavorazioni del rapportino, una riga per gruppo: squadra della ditta (team, chiave = id del caposquadra), persona
-- della ditta senza squadra (person, chiave = id della persona), ditta in subappalto o cottimo (company, chiave = nome
-- della ditta). Righe separate: due persone che scrivono su gruppi diversi non si sovrascrivono.
CREATE TABLE daily_report_works (
    id           UUID PRIMARY KEY,
    tenant_id    UUID         NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    report_id    UUID         NOT NULL REFERENCES daily_reports (id),
    group_kind   TEXT         NOT NULL CHECK (group_kind IN ('team', 'person', 'company')),
    group_key    TEXT         NOT NULL,
    description  TEXT,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CALL add_sync_columns('daily_report_works');
CALL enable_tenant_rls('daily_report_works');

CREATE UNIQUE INDEX daily_report_works_uq ON daily_report_works (tenant_id, report_id, group_kind, group_key)
    WHERE deleted_at IS NULL;

CREATE INDEX daily_reports_tenant_id_idx ON daily_reports (tenant_id);
CREATE INDEX daily_report_works_tenant_id_idx ON daily_report_works (tenant_id);
