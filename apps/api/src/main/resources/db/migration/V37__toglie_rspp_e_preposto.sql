-- ---------------------------------------------------------------------
-- Cantieri, voce 1.9g: RSPP e preposto escono del tutto dalle nomine (dopo V36 restavano nel JSON senza comparire).
-- Si tolgono le due chiavi da sites.appointments; le righe toccate cambiano versione e data, così i telefoni le
-- riscaricano. Come V33 e V36, il contesto azienda impostato qui è una cautela in più (le migrazioni saltano la RLS).
-- ---------------------------------------------------------------------
DO $$
DECLARE
    t UUID;
BEGIN
    FOR t IN SELECT id FROM tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);

        UPDATE sites s
        SET appointments = s.appointments - 'rspp' - 'preposto',
            version = s.version + 1, updated_at = now(), updated_by = 'migrazione V37'
        WHERE s.tenant_id = t AND s.appointments ?| ARRAY['rspp', 'preposto'];
    END LOOP;
END $$;
