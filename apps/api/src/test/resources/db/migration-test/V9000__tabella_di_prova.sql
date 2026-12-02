-- Solo per i test (location db/migration-test, mai nel jar di produzione): una tabella con la
-- struttura di una qualsiasi entità di dominio (ricettario di CLAUDE.md), per verificare che
-- add_sync_columns ed enable_tenant_rls isolino davvero i tenant anche senza entità di dominio.
CREATE TABLE prova_isolamento (
    id         UUID PRIMARY KEY,
    tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    nome       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX prova_isolamento_tenant_id_idx ON prova_isolamento (tenant_id);
CALL add_sync_columns('prova_isolamento');
CALL enable_tenant_rls('prova_isolamento');
