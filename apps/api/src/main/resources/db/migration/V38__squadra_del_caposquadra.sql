-- ---------------------------------------------------------------------
-- Maestranze, squadre (voce 1.12q della roadmap, ADR 0066; supera V32 e V34, cambia la chiave di V33).
-- La squadra non è più un'entità: è il caposquadra (workers.team_leader) con le persone che lo hanno come caposquadra
-- (workers.team_leader_id). Si tolgono squadre e squadra_membri; i periodi passati restano in team_leader_history.
-- regole: senza-sync (team_leader_history è uno storico del server: non va ai client)
-- ---------------------------------------------------------------------

-- Il caposquadra della squadra di una persona, oggi: lei stessa se è caposquadra, altrimenti il suo caposquadra.
-- Solo persone della ditta, e solo un caposquadra attivo, della ditta e con un cantiere. Nullo = non è in squadra.
-- Gira con i diritti di chi la chiama: la RLS di workers resta applicata.
CREATE FUNCTION caposquadra_di(p_tenant UUID, p_worker UUID) RETURNS UUID
    LANGUAGE sql STABLE
AS $$
SELECT l.id
FROM workers w
JOIN workers l ON l.tenant_id = w.tenant_id
              AND l.id = CASE WHEN w.team_leader THEN w.id ELSE w.team_leader_id END
WHERE w.tenant_id = p_tenant AND w.id = p_worker AND w.deleted_at IS NULL AND w.kind = 'company'
  AND l.team_leader AND l.active AND l.deleted_at IS NULL AND l.kind = 'company' AND l.site_id IS NOT NULL
$$;

-- ---------------------------------------------------------------------
-- Storico: chi era caposquadra e chi era sotto quale caposquadra, su quale cantiere, dal… al… (fine nulla = oggi).
-- Lo scrive solo il trigger su workers in fondo a questo file; i periodi delle squadre di 1.12m sono riportati qui
-- sotto con il nome della squadra (squad_name), che dopo non serve più.
-- ---------------------------------------------------------------------
CREATE TABLE team_leader_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    worker_id   UUID        NOT NULL REFERENCES workers (id) ON DELETE CASCADE,
    team_leader BOOLEAN     NOT NULL,              -- vero: in quel periodo guidava una squadra
    leader_id   UUID REFERENCES workers (id) ON DELETE SET NULL, -- il suo caposquadra (nullo per il caposquadra stesso)
    site_id     UUID REFERENCES sites (id),
    squad_name  TEXT,
    valid_from  TIMESTAMPTZ NOT NULL,
    valid_until TIMESTAMPTZ,
    changed_by  TEXT,
    CONSTRAINT team_leader_history_date_ck CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CALL enable_tenant_rls('team_leader_history');
CREATE INDEX team_leader_history_worker_idx ON team_leader_history (tenant_id, worker_id, valid_from);
CREATE INDEX team_leader_history_leader_idx ON team_leader_history (tenant_id, leader_id, valid_from)
    WHERE leader_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Dati esistenti, azienda per azienda (come V32 e V33: il contesto azienda è una cautela in più, le migrazioni girano
-- con l'utente proprietario). Le righe di workers, rapportini e compiti toccate cambiano versione e data, così i
-- client le riscaricano.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t UUID;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        -- 1. Storico dai periodi delle squadre (non quelli che iniziano dopo oggi: erano solo programmati). Le date
        --    diventano l'inizio del giorno a Roma; un periodo che finisce il giorno X dura fino all'inizio di X+1.
        INSERT INTO team_leader_history (tenant_id, worker_id, team_leader, leader_id, site_id, squad_name,
                                         valid_from, valid_until, changed_by)
        SELECT m.tenant_id, m.worker_id, m.role = 'leader',
               CASE WHEN m.role = 'leader' THEN NULL ELSE s.leader_id END, s.site_id, s.name,
               m.valid_from::timestamp AT TIME ZONE 'Europe/Rome',
               CASE WHEN m.valid_until IS NULL THEN NULL
                    ELSE (m.valid_until + 1)::timestamp AT TIME ZONE 'Europe/Rome' END,
               'migrazione V38'
        FROM squadra_membri m JOIN squadre s ON s.id = m.squad_id AND s.tenant_id = m.tenant_id
        WHERE m.tenant_id = t AND m.deleted_at IS NULL AND s.deleted_at IS NULL AND m.valid_from <= oggi_roma();

        -- 2. La scheda delle persone della ditta torna la fonte: il caposquadra è quello della squadra di oggi, il
        --    cantiere quello della squadra. Nessun caposquadra se non è in squadra, se la squadra non ne ha uno valido
        --    (caposquadra, attivo, della ditta) o se la persona è a sua volta caposquadra (1.12m lo permetteva: un
        --    caposquadra non sta nella squadra di un altro, ADR 0066).
        UPDATE workers w
        SET team_leader_id = x.leader_id,
            site_id = COALESCE(x.site_id, w.site_id),
            version = w.version + 1, updated_at = now(), updated_by = 'migrazione V38'
        FROM (SELECT w2.id,
                     CASE WHEN w2.team_leader OR NOT sq.capo_valido THEN NULL ELSE sq.leader_id END AS leader_id,
                     sq.site_id
              FROM workers w2
              LEFT JOIN LATERAL (SELECT s.leader_id, s.site_id,
                                        COALESCE(l.team_leader AND l.active AND l.kind = 'company'
                                                 AND l.deleted_at IS NULL, false) AS capo_valido
                                 FROM squadra_membri m
                                 JOIN squadre s ON s.id = m.squad_id AND s.tenant_id = m.tenant_id
                                 LEFT JOIN workers l ON l.id = s.leader_id AND l.tenant_id = s.tenant_id
                                 WHERE m.tenant_id = w2.tenant_id AND m.worker_id = w2.id
                                   AND m.deleted_at IS NULL AND s.deleted_at IS NULL AND s.active
                                   AND m.valid_from <= oggi_roma()
                                   AND (m.valid_until IS NULL OR m.valid_until >= oggi_roma())
                                 LIMIT 1) sq ON true
              WHERE w2.tenant_id = t AND w2.kind = 'company' AND w2.deleted_at IS NULL) x
        WHERE w.id = x.id AND w.tenant_id = t
          AND (w.team_leader_id IS DISTINCT FROM x.leader_id OR w.site_id IS DISTINCT FROM COALESCE(x.site_id, w.site_id));

        -- 3. Lo storico aperto deve dire la situazione di oggi: si chiude ciò che non corrisponde più alla scheda e si
        --    apre, da adesso, il periodo di chi guida o sta in una squadra e non ne ha uno aperto.
        UPDATE team_leader_history h
        SET valid_until = GREATEST(now(), h.valid_from)
        WHERE h.tenant_id = t AND h.valid_until IS NULL
          AND NOT EXISTS (SELECT 1 FROM workers w
                          WHERE w.tenant_id = h.tenant_id AND w.id = h.worker_id AND w.active AND w.deleted_at IS NULL
                            AND (w.team_leader OR w.team_leader_id IS NOT NULL) AND w.team_leader = h.team_leader
                            AND (w.team_leader OR w.team_leader_id IS NOT DISTINCT FROM h.leader_id)
                            AND w.site_id IS NOT DISTINCT FROM h.site_id);
        INSERT INTO team_leader_history (tenant_id, worker_id, team_leader, leader_id, site_id, valid_from, changed_by)
        SELECT w.tenant_id, w.id, w.team_leader, CASE WHEN w.team_leader THEN NULL ELSE w.team_leader_id END,
               w.site_id, now(), 'migrazione V38'
        FROM workers w
        WHERE w.tenant_id = t AND w.active AND w.deleted_at IS NULL
          AND (w.team_leader OR w.team_leader_id IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM team_leader_history h
                          WHERE h.tenant_id = w.tenant_id AND h.worker_id = w.id AND h.valid_until IS NULL);

        -- 4. Rapportini e lista da fare: la chiave della squadra torna l'id del caposquadra. Le squadre senza
        --    caposquadra restano con il loro id (la fotografia ha l'etichetta, la lista lo mostra come non trovato).
        UPDATE daily_report_works l
        SET group_key = s.leader_id::text, version = l.version + 1, updated_at = now(), updated_by = 'migrazione V38'
        FROM squadre s
        WHERE l.tenant_id = t AND l.group_kind = 'team' AND s.tenant_id = l.tenant_id
          AND s.id::text = l.group_key AND s.leader_id IS NOT NULL;

        UPDATE daily_reports r
        SET snapshot = (
                SELECT jsonb_agg(CASE WHEN e.g ->> 'kind' = 'team' AND s.leader_id IS NOT NULL
                                      THEN jsonb_set(e.g, '{key}', to_jsonb(s.leader_id::text)) ELSE e.g END
                                 ORDER BY e.ord)
                FROM jsonb_array_elements(r.snapshot) WITH ORDINALITY AS e(g, ord)
                LEFT JOIN squadre s ON s.tenant_id = r.tenant_id AND s.id::text = e.g ->> 'key'),
            version = r.version + 1, updated_at = now(), updated_by = 'migrazione V38'
        WHERE r.tenant_id = t AND jsonb_typeof(r.snapshot) = 'array' AND jsonb_array_length(r.snapshot) > 0
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.snapshot) g
                      JOIN squadre s ON s.tenant_id = r.tenant_id AND s.id::text = g ->> 'key'
                      WHERE g ->> 'kind' = 'team' AND s.leader_id IS NOT NULL);

        UPDATE todo_tasks c
        SET assignee_teams = (
                SELECT COALESCE(jsonb_agg(COALESCE(to_jsonb(s.leader_id::text), to_jsonb(e.v)) ORDER BY e.ord),
                                '[]'::jsonb)
                FROM jsonb_array_elements_text(c.assignee_teams) WITH ORDINALITY AS e(v, ord)
                LEFT JOIN squadre s ON s.tenant_id = c.tenant_id AND s.id::text = e.v),
            version = c.version + 1, updated_at = now(), updated_by = 'migrazione V38'
        WHERE c.tenant_id = t AND jsonb_array_length(c.assignee_teams) > 0
          AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(c.assignee_teams) e(v)
                      JOIN squadre s ON s.tenant_id = c.tenant_id AND s.id::text = e.v
                      WHERE s.leader_id IS NOT NULL);
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END $$;

-- Il cantiere di una persona: quello del suo caposquadra se è in squadra, altrimenti quello della scheda. Il giorno
-- resta nella firma per chi la chiama già così: senza le squadre vale la situazione di oggi.
CREATE OR REPLACE FUNCTION cantiere_persona(p_tenant UUID, p_worker UUID, p_day DATE) RETURNS UUID
    LANGUAGE sql STABLE
AS $$
SELECT COALESCE(
    (SELECT l.site_id FROM workers l WHERE l.tenant_id = p_tenant AND l.id = caposquadra_di(p_tenant, p_worker)),
    (SELECT w.site_id FROM workers w WHERE w.tenant_id = p_tenant AND w.id = p_worker AND w.deleted_at IS NULL))
$$;

DROP TABLE squadra_membri;
DROP TABLE squadre;

-- ---------------------------------------------------------------------
-- Trigger dello storico: a ogni cambio di caposquadra, squadra, cantiere, attività o cancellazione chiude il periodo
-- aperto della persona e, se guida o sta in una squadra, ne apre uno nuovo. Più cambi nella stessa transazione lasciano
-- solo l'ultimo (un periodo iniziato in questa transazione si cancella invece di chiuderlo a durata zero).
-- ---------------------------------------------------------------------
CREATE FUNCTION registra_storico_caposquadra() RETURNS trigger
    LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.team_leader IS NOT DISTINCT FROM OLD.team_leader
       AND NEW.team_leader_id IS NOT DISTINCT FROM OLD.team_leader_id
       AND NEW.site_id IS NOT DISTINCT FROM OLD.site_id
       AND NEW.active IS NOT DISTINCT FROM OLD.active
       AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
        RETURN NEW;
    END IF;
    DELETE FROM team_leader_history
    WHERE tenant_id = NEW.tenant_id AND worker_id = NEW.id AND valid_until IS NULL AND valid_from = now();
    UPDATE team_leader_history SET valid_until = now()
    WHERE tenant_id = NEW.tenant_id AND worker_id = NEW.id AND valid_until IS NULL;
    IF NEW.active AND NEW.deleted_at IS NULL AND (NEW.team_leader OR NEW.team_leader_id IS NOT NULL) THEN
        INSERT INTO team_leader_history (tenant_id, worker_id, team_leader, leader_id, site_id, valid_from, changed_by)
        VALUES (NEW.tenant_id, NEW.id, NEW.team_leader,
                CASE WHEN NEW.team_leader THEN NULL ELSE NEW.team_leader_id END, NEW.site_id, now(), NEW.updated_by);
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER workers_storico_caposquadra
    AFTER INSERT OR UPDATE ON workers
    FOR EACH ROW EXECUTE FUNCTION registra_storico_caposquadra();
