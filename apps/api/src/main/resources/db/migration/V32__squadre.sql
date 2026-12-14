-- ---------------------------------------------------------------------
-- Maestranze, squadra di cantiere come entità (voce 1.12m della roadmap, docs/moduli/maestranze.md,
-- «Proposta: la squadra come entità», domande confermate da Alex il 14/12/2026; ADR 0060).
-- ---------------------------------------------------------------------

-- Una squadra appartiene a UN cantiere e ha un caposquadra (una persona con team_leader). Una squadra non cambia
-- cantiere: se ne crea una nuova e la vecchia si disattiva, così ore e rapportini passati restano al cantiere giusto.
CREATE TABLE squadre (
    id          UUID PRIMARY KEY,                               -- UUID v7 dal client
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    site_id     UUID        NOT NULL REFERENCES sites (id),
    name        TEXT        NOT NULL,
    leader_id   UUID        NOT NULL REFERENCES workers (id),
    active      BOOLEAN     NOT NULL DEFAULT true,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CALL add_sync_columns('squadre');
CALL enable_tenant_rls('squadre');
CREATE INDEX squadre_site_idx ON squadre (tenant_id, site_id, name) WHERE deleted_at IS NULL;
CREATE INDEX squadre_leader_idx ON squadre (tenant_id, leader_id) WHERE deleted_at IS NULL;

-- Chi fa parte di una squadra, dal giorno al giorno (storico). Una persona sta in una sola squadra al giorno:
-- i periodi non si sovrappongono (lo verifica il servizio, perché i periodi sono per riga cancellabile).
CREATE TABLE squadra_membri (
    id          UUID PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    squad_id    UUID        NOT NULL REFERENCES squadre (id),
    worker_id   UUID        NOT NULL REFERENCES workers (id),
    valid_from  DATE        NOT NULL,
    valid_until DATE,
    role        TEXT        NOT NULL DEFAULT 'worker' CHECK (role IN ('leader', 'worker')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT squadra_membri_date_ck CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CALL add_sync_columns('squadra_membri');
CALL enable_tenant_rls('squadra_membri');
CREATE INDEX squadra_membri_squad_idx ON squadra_membri (tenant_id, squad_id) WHERE deleted_at IS NULL;
CREATE INDEX squadra_membri_worker_idx ON squadra_membri (tenant_id, worker_id, valid_from) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Dati esistenti: una squadra per ogni caposquadra attivo con un cantiere, con lui e le persone della ditta che lo
-- hanno come caposquadra. Le migrazioni girano con l'utente proprietario dello schema (superuser nell'immagine
-- PostgreSQL, che salta la RLS); il contesto azienda impostato qui è una cautela in più, non una dipendenza.
-- L'inizio, se la persona non ha «dal», è oggi o, se «fino al» è già passato, quel giorno (il periodo non finisce prima di
-- iniziare). Non tocca workers: team_leader_id, site_id e le date restano come sono (diventeranno derivati più avanti).
-- Rapportini e lista da fare continuano a usare l'id del caposquadra (voce 1.12n).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t UUID;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        CREATE TEMP TABLE squadre_nuove ON COMMIT DROP AS
        SELECT gen_random_uuid() AS squad_id, w.id AS leader_id
        FROM workers w
        WHERE w.tenant_id = t AND w.deleted_at IS NULL AND w.active AND w.team_leader
          AND w.kind = 'company' AND w.site_id IS NOT NULL;

        INSERT INTO squadre (id, tenant_id, site_id, name, leader_id, active, created_by, updated_by)
        SELECT n.squad_id, t, w.site_id, 'Squadra ' || w.last_name, w.id, true, 'migrazione V32', 'migrazione V32'
        FROM squadre_nuove n
        JOIN workers w ON w.id = n.leader_id;

        INSERT INTO squadra_membri (id, tenant_id, squad_id, worker_id, valid_from, valid_until, role,
                                    created_by, updated_by)
        SELECT gen_random_uuid(), t, n.squad_id, w.id, COALESCE(w.site_from, LEAST(CURRENT_DATE, w.site_until)), w.site_until, 'leader',
               'migrazione V32', 'migrazione V32'
        FROM squadre_nuove n
        JOIN workers w ON w.id = n.leader_id;

        INSERT INTO squadra_membri (id, tenant_id, squad_id, worker_id, valid_from, valid_until, role,
                                    created_by, updated_by)
        SELECT gen_random_uuid(), t, n.squad_id, m.id, COALESCE(m.site_from, LEAST(CURRENT_DATE, m.site_until)), m.site_until, 'worker',
               'migrazione V32', 'migrazione V32'
        FROM squadre_nuove n
        JOIN workers m ON m.team_leader_id = n.leader_id AND m.tenant_id = t
        WHERE m.deleted_at IS NULL AND m.active AND m.kind = 'company' AND NOT m.team_leader;

        DROP TABLE squadre_nuove;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END $$;
