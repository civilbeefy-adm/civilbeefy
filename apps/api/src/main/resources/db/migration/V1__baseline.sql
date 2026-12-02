-- =====================================================================
-- V1 — Baseline multi-tenant
--
-- Regola del progetto: ogni tabella di dominio ha
--   tenant_id UUID NOT NULL REFERENCES tenants(id) + indice su tenant_id
-- e la Row Level Security attiva (vedi enable_tenant_rls più sotto).
--
-- Le migrazioni girano con l'utente proprietario dello schema; l'applicazione
-- si collega con il ruolo ${appRole}, che non è superuser né proprietario.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tenant: un'azienda cliente oppure un tenant demo.
-- ---------------------------------------------------------------------
CREATE TABLE tenants (
    id          UUID        PRIMARY KEY,
    name        TEXT        NOT NULL,
    slug        TEXT        NOT NULL UNIQUE,
    kind        TEXT        NOT NULL CHECK (kind IN ('customer', 'demo')),
    status      TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'expired')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Licenze: definiscono gli entitlement commerciali del tenant.
-- signature è valorizzata solo per le licenze offline (token firmato).
-- ---------------------------------------------------------------------
CREATE TABLE licenses (
    id                UUID        PRIMARY KEY,
    tenant_id         UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    plan              TEXT        NOT NULL,
    max_users         INTEGER     NOT NULL CHECK (max_users > 0),
    features          JSONB       NOT NULL DEFAULT '[]'::jsonb,
    ai_quota_monthly  INTEGER     NOT NULL DEFAULT 0 CHECK (ai_quota_monthly >= 0),
    valid_from        TIMESTAMPTZ NOT NULL,
    valid_until       TIMESTAMPTZ,
    signature         TEXT,
    CONSTRAINT licenses_validity_chk CHECK (valid_until IS NULL OR valid_until > valid_from)
);

CREATE INDEX licenses_tenant_id_idx ON licenses (tenant_id);

-- ---------------------------------------------------------------------
-- Tenant corrente della sessione.
-- L'applicazione imposta app.tenant_id su ogni connessione presa dal pool
-- (TenantAwareDataSource). Se il parametro manca o è vuoto la funzione
-- restituisce NULL e le policy non lasciano passare alcuna riga (fail-closed).
-- ---------------------------------------------------------------------
CREATE FUNCTION current_tenant_id() RETURNS UUID
    LANGUAGE sql
    STABLE
AS $$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

-- ---------------------------------------------------------------------
-- Attivazione della Row Level Security sulle tabelle di dominio.
--
-- COME APPLICARLA A OGNI NUOVA TABELLA (in una nuova migrazione):
--
--   CREATE TABLE orders (
--       id         UUID PRIMARY KEY,
--       tenant_id  UUID NOT NULL REFERENCES tenants (id),
--       ...
--   );
--   CREATE INDEX orders_tenant_id_idx ON orders (tenant_id);
--   CALL enable_tenant_rls('orders');
--
-- La procedura abilita e FORZA la RLS (vale anche per il proprietario
-- della tabella, purché non superuser) e crea la policy tenant_isolation,
-- che filtra le letture e blocca scritture su tenant diversi dal corrente.
-- ---------------------------------------------------------------------
CREATE PROCEDURE enable_tenant_rls(target regclass)
    LANGUAGE plpgsql
AS $$
BEGIN
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
    EXECUTE format(
        'CREATE POLICY tenant_isolation ON %s '
        'USING (tenant_id = current_tenant_id()) '
        'WITH CHECK (tenant_id = current_tenant_id())',
        target);
END;
$$;

CALL enable_tenant_rls('licenses');

-- La tabella tenants non ha tenant_id: ogni tenant vede solo la propria riga.
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
    USING (id = current_tenant_id())
    WITH CHECK (id = current_tenant_id());


-- Registro delle chiamate all'assistente AI: tenant, utente, modello, token e costo stimato.
-- Serve per la quota mensile (ai_quota_monthly) e per la rendicontazione.
CREATE TABLE ai_usage (
    id                  UUID           PRIMARY KEY,
    tenant_id           UUID           NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    user_id             TEXT           NOT NULL,
    model               TEXT           NOT NULL,
    input_tokens        INTEGER        NOT NULL DEFAULT 0,
    output_tokens       INTEGER        NOT NULL DEFAULT 0,
    estimated_cost_eur  NUMERIC(12, 6) NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX ai_usage_tenant_id_idx ON ai_usage (tenant_id, created_at);
CALL enable_tenant_rls('ai_usage');

-- =====================================================================
-- V4 — Notifiche e comunicazioni ai dipendenti
--
-- app_users               rubrica locale degli utenti del tenant (dai claim del token, a ogni accesso)
-- notifications           messaggio (di sistema o comunicazione di un amministratore)
-- notification_recipients destinatari con stato: letta, presa visione
-- email_deliveries        coda di invio email
-- =====================================================================

-- Rubrica: serve a risolvere i destinatari "ruolo" e "tutta l'azienda" senza dipendere
-- dalle API del provider di identità. Contiene solo chi ha già effettuato almeno un accesso.
CREATE TABLE app_users (
    tenant_id      UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    user_id        TEXT        NOT NULL,                 -- claim sub
    username       TEXT,
    name           TEXT,
    email          TEXT,
    roles          TEXT[]      NOT NULL DEFAULT '{}',    -- ruoli applicativi (admin, operator, viewer)
    first_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX app_users_tenant_id_idx ON app_users (tenant_id);
CALL enable_tenant_rls('app_users');

CREATE TABLE notifications (
    id              UUID        PRIMARY KEY,             -- generato dal client per le comunicazioni
    tenant_id       UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    kind            TEXT        NOT NULL CHECK (kind IN ('system', 'announcement')),
    type            TEXT        NOT NULL,                -- es. "announcement", "announcement", "users.invited"
    title           TEXT        NOT NULL,
    body            TEXT        NOT NULL DEFAULT '',
    link            TEXT,                                -- percorso nell'app, es. /notifiche
    audience_type   TEXT        NOT NULL CHECK (audience_type IN ('user', 'role', 'tenant')),
    audience_value  TEXT,                                -- user_id o ruolo; NULL per tutta l'azienda
    requires_ack    BOOLEAN     NOT NULL DEFAULT false,  -- richiede la presa visione
    send_email      BOOLEAN     NOT NULL DEFAULT false,
    sender_user_id  TEXT,                                -- NULL per le notifiche di sistema
    sender_name     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT notifications_audience_chk CHECK ((audience_type = 'tenant') = (audience_value IS NULL))
);
CREATE INDEX notifications_tenant_id_idx ON notifications (tenant_id, created_at DESC);
CALL enable_tenant_rls('notifications');

CREATE TABLE notification_recipients (
    notification_id  UUID        NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
    tenant_id        UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    user_id          TEXT        NOT NULL,
    assigned_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at          TIMESTAMPTZ,
    acknowledged_at  TIMESTAMPTZ,                        -- ora del server alla ricezione della conferma
    PRIMARY KEY (notification_id, user_id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_users (tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX notification_recipients_tenant_id_idx ON notification_recipients (tenant_id);
CREATE INDEX notification_recipients_user_idx ON notification_recipients (tenant_id, user_id, read_at);
CALL enable_tenant_rls('notification_recipients');

-- Coda email. Oltre alla policy per tenant, il processo di invio (che serve tutti i tenant)
-- vede le righe solo se dichiara esplicitamente il proprio ruolo: app.worker = 'email-dispatcher'.
CREATE TABLE email_deliveries (
    id               UUID        PRIMARY KEY,
    tenant_id        UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    notification_id  UUID        NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
    user_id          TEXT        NOT NULL,
    to_address       TEXT        NOT NULL,
    subject          TEXT        NOT NULL,
    body_text        TEXT        NOT NULL,
    status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts         INTEGER     NOT NULL DEFAULT 0,
    next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error       TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at          TIMESTAMPTZ
);
CREATE INDEX email_deliveries_tenant_id_idx ON email_deliveries (tenant_id);
CREATE INDEX email_deliveries_pending_idx ON email_deliveries (next_attempt_at) WHERE status = 'pending';
CALL enable_tenant_rls('email_deliveries');
CREATE POLICY email_dispatcher ON email_deliveries
    USING (current_setting('app.worker', true) = 'email-dispatcher')
    WITH CHECK (current_setting('app.worker', true) = 'email-dispatcher');

-- ---------------------------------------------------------------------
-- Console di amministrazione della piattaforma (ADR 0010).
--
-- Gli amministratori della piattaforma gestiscono tutte le aziende: l'API lavora per loro con
-- app.worker = 'platform-admin' (WorkerContext). La RLS resta attiva: si aggiungono policy
-- dedicate SOLO sulle tabelle che servono (aziende, licenze, registro), che si sommano a
-- tenant_isolation. Le tabelle di dominio (notifiche, allegati, …) restano visibili solo al tenant.
-- ---------------------------------------------------------------------

CREATE POLICY platform_admin ON tenants
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');

CREATE POLICY platform_admin ON licenses
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');

-- Registro delle operazioni della console: chi ha fatto cosa, su quale azienda.
-- Mai password o segreti nei dettagli.
CREATE TABLE platform_audit (
    id          UUID        PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    actor_id    TEXT        NOT NULL,                  -- claim sub dell'amministratore (realm piattaforma)
    actor_name  TEXT,
    action      TEXT        NOT NULL,                  -- es. tenant.create, user.disable
    details     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX platform_audit_tenant_idx ON platform_audit (tenant_id, created_at DESC);
CALL enable_tenant_rls('platform_audit');
CREATE POLICY platform_admin ON platform_audit
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');

-- =====================================================================
-- V6 — Fondamenta della sincronizzazione: cancellazione logica,
--      blocco ottimistico e tracciatura di chi scrive.
--
-- deleted_at  Cancellazione logica. La riga resta in tabella come
--             "tombstone": è l'unico modo di propagare una cancellazione
--             ai dispositivi che erano offline (GET /api/sync/changes,
--             voce 1.2 della roadmap). NULL = record attivo.
-- version     Blocco ottimistico (@Version di JPA): due scritture
--             concorrenti sullo stesso record non si sovrascrivono in
--             silenzio.
-- created_by  Claim `sub` di chi ha creato il record.
-- updated_by  Claim `sub` di chi lo ha modificato o cancellato.
--             TEXT come app_users.user_id: l'id del provider di identità
--             non è necessariamente un UUID. NULL per i record scritti da
--             un processo di sistema (es. dati di esempio del tenant demo).
--
-- Le colonne sono nullable (o con un default) perché la tabella contiene
-- già dei record: la migrazione non richiede di inventare valori.
-- =====================================================================

-- Come enable_tenant_rls (V1): la plumbing condivisa sta in una procedura, non in quattro righe
-- da ricopiare in ogni CREATE TABLE. Una tabella nuova fa:
--   CALL add_sync_columns('nome_tabella');
--   CALL enable_tenant_rls('nome_tabella');
CREATE PROCEDURE add_sync_columns(target regclass)
    LANGUAGE plpgsql
AS $$
BEGIN
    EXECUTE format(
        'ALTER TABLE %s '
        'ADD COLUMN deleted_at TIMESTAMPTZ, '
        'ADD COLUMN version    BIGINT NOT NULL DEFAULT 0, '
        'ADD COLUMN created_by TEXT, '
        'ADD COLUMN updated_by TEXT',
        target);
    EXECUTE format(
        'COMMENT ON COLUMN %s.deleted_at IS %L',
        target, 'Cancellazione logica: NULL = attivo, valorizzato = tombstone');
END;
$$;

-- =====================================================================
-- V21 — Allegati lato backend (roadmap 2.4, ADR 0016): metadati soltanto.
--
-- I byte non passano mai da questa tabella né dall'API: stanno nell'archivio compatibile S3,
-- alla chiave storage_key. Qui c'è solo ciò che serve a controllare permesso/tenant ed emettere
-- un URL firmato (ADR 0016 punto 6).
--
-- entity_type/entity_id  Entità e record a cui l'allegato è appeso (es. "nome_entita",
--                        l'id del record). Nessuna foreign key: un'unica tabella di allegati
--                        serve entità diverse, e un record collegato può essere cancellato
--                        logicamente senza dover prima ripulire i suoi allegati.
-- storage_key            Struttura "<tenant_id>/<entity_type>/<entity_id>/<id>" (ADR 0016 punto 5),
--                        fissata alla richiesta dell'URL di caricamento (prima riga, sha256 NULL) e
--                        mai ricalcolata dopo: così la conferma non può finire su una chiave diversa
--                        da quella firmata per il caricamento.
-- sha256                 NULL finché l'allegato è "in caricamento" (URL firmato emesso, bytes non
--                        ancora confermati); valorizzato dalla conferma, dopo il caricamento. Un
--                        allegato con sha256 NULL non compare in nessun elenco.
-- =====================================================================

CREATE TABLE attachments (
    id                  UUID        PRIMARY KEY,           -- generato dal client
    tenant_id           UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    entity_type         TEXT        NOT NULL,
    entity_id           UUID        NOT NULL,
    original_filename   TEXT        NOT NULL,
    mime_type           TEXT        NOT NULL,
    size_bytes          BIGINT      NOT NULL,
    sha256              TEXT,
    storage_key         TEXT        NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CALL add_sync_columns('attachments');
CALL enable_tenant_rls('attachments');

-- Elenco degli allegati di un record ("gli allegati di questo record"), più recenti prima: la query
-- sempre fatta, con l'ordinamento già incluso nell'indice (niente filesort).
CREATE INDEX attachments_entity_idx ON attachments (tenant_id, entity_type, entity_id, created_at DESC)
    WHERE deleted_at IS NULL;

-- Registro delle operazioni che l'amministratore dell'azienda fa sugli utenti (voce 5.4, ADR 0027).
-- Non contiene mai password. Le operazioni della console di piattaforma stanno in platform_audit.
CREATE TABLE audit_utenti (
    id          UUID PRIMARY KEY,
    tenant_id   UUID        NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    actor_id    TEXT        NOT NULL,                       -- claim sub di chi ha operato
    actor_name  TEXT,
    action      TEXT        NOT NULL,                       -- user.invite, user.role, user.enable, user.disable, user.reinvite
    details     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_utenti_tenant_created_idx ON audit_utenti (tenant_id, created_at DESC);
CALL enable_tenant_rls('audit_utenti');

-- ---------------------------------------------------------------------
-- Privilegi del ruolo applicativo: solo DML, niente DDL.
-- I privilegi di default coprono anche le tabelle create dalle migrazioni future.
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${appRole}') THEN
        EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', '${appRole}');
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', '${appRole}');
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', '${appRole}');
        -- Lo storico di Flyway non riguarda l'applicazione.
        EXECUTE format('REVOKE ALL ON TABLE "${flyway:table}" FROM %I', '${appRole}');
    ELSE
        RAISE WARNING 'Ruolo applicativo "%" inesistente: privilegi non concessi', '${appRole}';
    END IF;
END;
$$;
