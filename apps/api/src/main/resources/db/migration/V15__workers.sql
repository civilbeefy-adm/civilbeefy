-- ---------------------------------------------------------------------
-- Maestranze, elenco personale (voce 1.12a della roadmap, docs/moduli/maestranze.md).
-- ---------------------------------------------------------------------

-- Una persona che lavora nei cantieri: dipendente della ditta, di un subappaltatore o a cottimo. site_id è il
-- cantiere su cui è impegnata (vuoto = disponibile; una persona sta su un solo cantiere alla volta).
-- team_leader_id è il suo caposquadra (un'altra persona dell'elenco); user_id è il claim sub dell'utente collegato,
-- che servirà a «Le mie ore» (1.12b). Le ore del giorno arrivano con la voce 1.12b (tabella work_hours).
CREATE TABLE workers (
    id              UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id       UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    kind            TEXT           NOT NULL DEFAULT 'company'
        CHECK (kind IN ('company', 'subcontract', 'piecework')),
    first_name      TEXT           NOT NULL,
    last_name       TEXT           NOT NULL,
    qualification   TEXT,
    company_name    TEXT,
    hourly_cost     NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (hourly_cost >= 0),
    phone           TEXT,
    email           TEXT,
    active          BOOLEAN        NOT NULL DEFAULT true,
    site_id         UUID REFERENCES sites (id),
    team_leader     BOOLEAN        NOT NULL DEFAULT false,
    team_leader_id  UUID REFERENCES workers (id),
    user_id         TEXT,
    notes           TEXT,
    created_at      TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CHECK (team_leader_id IS NULL OR team_leader_id <> id)
);
CALL add_sync_columns('workers');
CALL enable_tenant_rls('workers');

-- Elenco ordinato per cognome e nome; persone per cantiere; un utente collegato a una sola persona attiva.
CREATE INDEX workers_name_idx ON workers (tenant_id, last_name, first_name) WHERE deleted_at IS NULL;
CREATE INDEX workers_site_idx ON workers (tenant_id, site_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX workers_user_uq ON workers (tenant_id, user_id) WHERE deleted_at IS NULL AND user_id IS NOT NULL;
