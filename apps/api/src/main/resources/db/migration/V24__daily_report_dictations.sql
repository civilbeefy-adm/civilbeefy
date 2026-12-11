-- ---------------------------------------------------------------------
-- Rapportini: racconti a voce o scritti, trascritti e smistati con l'IA (voce 1.13b, ADR 0047).
-- ---------------------------------------------------------------------

-- Un racconto del capocantiere per il rapportino di un cantiere e giorno. L'audio (WAV registrato sul dispositivo,
-- anche offline) è un allegato con entity_type = 'daily_report_dictations'; quando arriva il server lo fa trascrivere
-- dall'IA (status recorded → transcribing → ready, oppure failed con il motivo in error). proposal è l'ultima proposta
-- di smistamento tra i gruppi presenti; il capocantiere la controlla e la aggiunge alle lavorazioni (status sorted).
-- Alla chiusura del rapportino l'audio si cancella e resta il testo (decisione di Alex, domanda V2).
-- site_id e report_date ripetono quelli del rapportino: il racconto registrato offline può arrivare prima del
-- rapportino, che il server crea come per le lavorazioni.
CREATE TABLE daily_report_dictations (
    id                UUID PRIMARY KEY,
    tenant_id         UUID         NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    report_id         UUID         NOT NULL REFERENCES daily_reports (id),
    site_id           UUID         NOT NULL REFERENCES sites (id),
    report_date       DATE         NOT NULL,
    has_audio         BOOLEAN      NOT NULL DEFAULT false,
    duration_seconds  INTEGER      CHECK (duration_seconds BETWEEN 0 AND 3600),
    text              TEXT,
    status            TEXT         NOT NULL DEFAULT 'ready'
        CHECK (status IN ('recorded', 'transcribing', 'ready', 'sorted', 'failed')),
    error             TEXT,
    proposal          JSONB,
    created_by_name   TEXT,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CALL add_sync_columns('daily_report_dictations');
CALL enable_tenant_rls('daily_report_dictations');

CREATE INDEX daily_report_dictations_report_idx ON daily_report_dictations (tenant_id, report_id)
    WHERE deleted_at IS NULL;
CREATE INDEX daily_report_dictations_tenant_id_idx ON daily_report_dictations (tenant_id);
