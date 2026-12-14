-- ---------------------------------------------------------------------
-- Maestranze e Rapportini, squadre (voce 1.12o della roadmap, ADR 0062; segue 1.12m, V32, ADR 0060).
-- La squadra del rapportino (group_key) e della lista da fare (assignee_teams) diventa l'id della squadra, non più
-- quello del caposquadra; il cantiere di una persona della ditta è quello della sua squadra di oggi.
-- ---------------------------------------------------------------------

-- Oggi come lo intende l'azienda (Europe/Rome), per le query SQL che non ricevono il giorno dal servizio.
CREATE FUNCTION oggi_roma() RETURNS DATE
    LANGUAGE sql STABLE
AS $$ SELECT (now() AT TIME ZONE 'Europe/Rome')::date $$;

-- Il cantiere su cui lavora una persona in un giorno: quello della sua squadra (periodo valido quel giorno); se non è
-- in squadra, quello salvato nella scheda (workers.site_id), perché chi non ha un caposquadra non può entrare in
-- squadra e non deve perdere il cantiere. Gira con i diritti di chi la chiama: la RLS delle tabelle resta applicata.
CREATE FUNCTION cantiere_persona(p_tenant UUID, p_worker UUID, p_day DATE) RETURNS UUID
    LANGUAGE sql STABLE
AS $$
SELECT COALESCE(
    (SELECT s.site_id
     FROM squadra_membri m
     JOIN squadre s ON s.id = m.squad_id AND s.tenant_id = m.tenant_id
     WHERE m.tenant_id = p_tenant AND m.worker_id = p_worker
       AND m.deleted_at IS NULL AND s.deleted_at IS NULL
       AND m.valid_from <= p_day AND (m.valid_until IS NULL OR m.valid_until >= p_day)
     LIMIT 1),
    (SELECT w.site_id FROM workers w WHERE w.tenant_id = p_tenant AND w.id = p_worker AND w.deleted_at IS NULL))
$$;

-- ---------------------------------------------------------------------
-- Dati esistenti. Per ogni azienda, il caposquadra diventa la sua squadra sul cantiere del rapportino o del compito
-- (se ce ne sono più d'una, prima l'attiva e poi la più vecchia). Ciò che non corrisponde a nessuna squadra resta com'è:
-- l'app legge una chiave che non è una squadra come il vecchio id del caposquadra, quindi lo storico non si perde.
-- Le righe toccate cambiano versione e data, così i telefoni le riscaricano. Come V32, il contesto azienda impostato
-- qui è una cautela in più (le migrazioni girano con l'utente proprietario, che salta la RLS).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t UUID;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        -- Lavorazioni del rapportino: group_key delle squadre.
        UPDATE daily_report_works l
        SET group_key = x.squad_id::text, version = l.version + 1, updated_at = now(), updated_by = 'migrazione V33'
        FROM (SELECT DISTINCT ON (l2.id) l2.id AS work_id, s.id AS squad_id
              FROM daily_report_works l2
              JOIN daily_reports r ON r.id = l2.report_id AND r.tenant_id = l2.tenant_id
              JOIN squadre s ON s.tenant_id = l2.tenant_id AND s.site_id = r.site_id AND s.deleted_at IS NULL
                            AND s.leader_id::text = l2.group_key
              WHERE l2.tenant_id = t AND l2.group_kind = 'team'
              ORDER BY l2.id, s.active DESC, s.created_at) x
        WHERE l.id = x.work_id AND l.tenant_id = t;

        -- Fotografia dei rapportini chiusi: la chiave dei gruppi «team» (l'etichetta storica non cambia).
        UPDATE daily_reports r
        SET snapshot = (
                SELECT jsonb_agg(CASE WHEN e.g ->> 'kind' = 'team' AND sq.id IS NOT NULL
                                      THEN jsonb_set(e.g, '{key}', to_jsonb(sq.id::text)) ELSE e.g END
                                 ORDER BY e.ord)
                FROM jsonb_array_elements(r.snapshot) WITH ORDINALITY AS e(g, ord)
                LEFT JOIN LATERAL (SELECT s.id FROM squadre s
                                   WHERE s.tenant_id = r.tenant_id AND s.site_id = r.site_id AND s.deleted_at IS NULL
                                     AND s.leader_id::text = e.g ->> 'key'
                                   ORDER BY s.active DESC, s.created_at LIMIT 1) sq ON true),
            version = r.version + 1, updated_at = now(), updated_by = 'migrazione V33'
        WHERE r.tenant_id = t AND jsonb_typeof(r.snapshot) = 'array' AND jsonb_array_length(r.snapshot) > 0
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.snapshot) g
                      JOIN squadre s ON s.tenant_id = r.tenant_id AND s.site_id = r.site_id AND s.deleted_at IS NULL
                                    AND s.leader_id::text = g ->> 'key'
                      WHERE g ->> 'kind' = 'team');

        -- Lista da fare: assignee_teams, un elemento alla volta, nello stesso ordine.
        UPDATE todo_tasks c
        SET assignee_teams = (
                SELECT COALESCE(jsonb_agg(COALESCE(to_jsonb(sq.id::text), to_jsonb(e.v)) ORDER BY e.ord), '[]'::jsonb)
                FROM jsonb_array_elements_text(c.assignee_teams) WITH ORDINALITY AS e(v, ord)
                LEFT JOIN LATERAL (SELECT s.id FROM squadre s
                                   WHERE s.tenant_id = c.tenant_id AND s.site_id = c.site_id AND s.deleted_at IS NULL
                                     AND s.leader_id::text = e.v
                                   ORDER BY s.active DESC, s.created_at LIMIT 1) sq ON true),
            version = c.version + 1, updated_at = now(), updated_by = 'migrazione V33'
        WHERE c.tenant_id = t AND jsonb_array_length(c.assignee_teams) > 0
          AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(c.assignee_teams) e(v)
                      JOIN squadre s ON s.tenant_id = c.tenant_id AND s.site_id = c.site_id AND s.deleted_at IS NULL
                                    AND s.leader_id::text = e.v);
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END $$;
