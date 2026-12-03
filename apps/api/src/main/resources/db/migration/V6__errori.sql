-- =====================================================================
-- V6 — Errori dell'API nella console di piattaforma (docs/moduli/errori.md, ADR 0034)
--
-- Una riga per occorrenza di un log WARN/ERROR. Tabella visibile SOLO alla piattaforma: nessuna
-- policy per le aziende. Lettura con app.worker = 'platform-admin'; inserimento e pulizia con il
-- worker dedicato 'error-log' (che può anche leggere, perché la DELETE con WHERE richiede la SELECT).
-- tenant_id è un UUID SENZA chiave esterna (come ADR 0033): le righe di un'azienda eliminata
-- scadono con la conservazione di 30 giorni. Mai messaggi di eccezione né valori dei parametri.
-- =====================================================================
CREATE TABLE platform_errors (
    id               UUID        PRIMARY KEY,                        -- UUID v7 generato dal server
    occurred_at      TIMESTAMPTZ NOT NULL,
    level            TEXT        NOT NULL CHECK (level IN ('WARN', 'ERROR')),
    logger           TEXT        NOT NULL,
    message_template TEXT        NOT NULL CHECK (length(message_template) <= 500),
    exception_class  TEXT,
    stack_trace      TEXT,
    fingerprint      TEXT        NOT NULL,
    tenant_id        UUID,
    request_id       TEXT        CHECK (length(request_id) <= 64)
);
CREATE INDEX platform_errors_occurred_at_idx ON platform_errors (occurred_at);
CREATE INDEX platform_errors_fingerprint_idx ON platform_errors (fingerprint, occurred_at);
CREATE INDEX platform_errors_tenant_idx ON platform_errors (tenant_id, occurred_at);
CREATE INDEX platform_errors_request_id_idx ON platform_errors (request_id);

ALTER TABLE platform_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_errors FORCE ROW LEVEL SECURITY;

CREATE POLICY platform_errors_select ON platform_errors FOR SELECT
    USING (current_setting('app.worker', true) IN ('platform-admin', 'error-log'));
CREATE POLICY platform_errors_insert ON platform_errors FOR INSERT
    WITH CHECK (current_setting('app.worker', true) = 'error-log');
CREATE POLICY platform_errors_delete ON platform_errors FOR DELETE
    USING (current_setting('app.worker', true) = 'error-log');
