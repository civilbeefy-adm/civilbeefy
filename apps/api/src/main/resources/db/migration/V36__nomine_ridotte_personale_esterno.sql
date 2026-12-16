-- ---------------------------------------------------------------------
-- Cantieri, voce 1.9e (docs/moduli/cantieri.md): le nomine restano Responsabile di commessa, Direttore di cantiere e
-- Capocantiere. RUP, direttore lavori, CSE e collaudatore passano al personale esterno (colonna contacts, stessi nomi
-- di ruolo del menu della voce 1.9f). rspp e preposto restano nel JSON ma non si mostrano più.
-- Una nomina con nome diventa una riga di contacts, se non c'è già una riga con lo stesso ruolo e lo stesso nome;
-- il collegamento a un utente si perde (sono figure esterne). Le righe toccate cambiano versione e data, così i telefoni
-- le riscaricano. Come V33, il contesto azienda impostato qui è una cautela in più (le migrazioni saltano la RLS).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t UUID;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        UPDATE sites s
        SET contacts = s.contacts || COALESCE((
                SELECT jsonb_agg(jsonb_build_object('role', m.ruolo, 'name', m.nome) ORDER BY m.ord)
                FROM (SELECT v.ruolo, v.ord,
                             btrim(CASE WHEN jsonb_typeof(s.appointments -> v.chiave) = 'string'
                                        THEN s.appointments ->> v.chiave
                                        ELSE s.appointments -> v.chiave ->> 'name' END) AS nome
                      FROM (VALUES ('rup', 'RUP', 1), ('dl', 'Direttore lavori', 2), ('cse', 'CSE', 3),
                                   ('collaudatore', 'Collaudatore', 4)) AS v (chiave, ruolo, ord)
                      WHERE s.appointments ? v.chiave) m
                WHERE m.nome IS NOT NULL AND m.nome <> ''
                  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.contacts) c
                                  WHERE c ->> 'role' = m.ruolo AND c ->> 'name' = m.nome)
            ), '[]'::jsonb),
            appointments = s.appointments - 'rup' - 'dl' - 'cse' - 'collaudatore',
            version = s.version + 1, updated_at = now(), updated_by = 'migrazione V36'
        WHERE s.tenant_id = t AND s.appointments ?| ARRAY['rup', 'dl', 'cse', 'collaudatore'];
    END LOOP;
END $$;
