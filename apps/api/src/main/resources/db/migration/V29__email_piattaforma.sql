-- =====================================================================
-- V29 — Coda email della piattaforma (voce 1.5b, ADR 0058)
--
-- Email per gli amministratori della piattaforma (riepilogo giornaliero dei pagamenti), che non
-- appartengono a nessuna azienda: email_deliveries è per tenant e non va bene. Nessun tenant_id.
-- La scrive il processo giornaliero (app.worker = 'platform-admin'), la svuota InviatoreEmail
-- (app.worker = 'email-dispatcher'): nessuna policy per le aziende.
-- =====================================================================

-- regole: senza-rls (tabella tecnica senza tenant: RLS con le policy dei worker qui sotto, ADR 0058)
-- regole: senza-sync (coda del server, non si sincronizza con i client)
CREATE TABLE platform_email_outbox (
    id               UUID        PRIMARY KEY,
    -- Chiave di unicità (es. riepilogo del giorno per destinatario): un secondo processo non duplica l'email.
    dedupe_key       TEXT        NOT NULL UNIQUE,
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
CREATE INDEX platform_email_outbox_pending_idx ON platform_email_outbox (next_attempt_at) WHERE status = 'pending';

ALTER TABLE platform_email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_email_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin ON platform_email_outbox
    USING (current_setting('app.worker', true) = 'platform-admin')
    WITH CHECK (current_setting('app.worker', true) = 'platform-admin');
CREATE POLICY email_dispatcher ON platform_email_outbox
    USING (current_setting('app.worker', true) = 'email-dispatcher')
    WITH CHECK (current_setting('app.worker', true) = 'email-dispatcher');
