---
paths:
  - "apps/api/src/main/resources/db/**"
  - "docs/database.md"
---

# Database e migrazioni

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

## Nuova tabella di dominio

1. **Migrazione** `V<n>__nome.sql` (numero: vedi ADR 0013):
   ```sql
   CREATE TABLE nome_entita (
       id         UUID PRIMARY KEY,                               -- UUID v7 dal client
       tenant_id  UUID NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
       ...
       created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
       updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX nome_entita_tenant_id_idx ON nome_entita (tenant_id);
   CALL add_sync_columns('nome_entita');   -- deleted_at, version, created_by, updated_by (ADR 0018)
   CALL enable_tenant_rls('nome_entita');
   ```
   `add_sync_columns` ci va **subito**: aggiungere quelle colonne dopo, su una tabella piena, costa
   di più. L'indice dell'elenco e i vincoli di unicità applicativi (es. la P.IVA) sono **parziali**,
   `WHERE deleted_at IS NULL`: altrimenti l'elenco riordina anche i tombstone e un record cancellato
   impedisce di reinserire lo stesso dato.

Ogni modifica passa da una migrazione Flyway nuova, mai da una già applicata (ADR 0013, `.github/scripts/controlla-migrazioni.sh`). Numero: prenotalo con `task.sh prendi <id> --migrazione` (lavagna, ADR 0051).

Ogni tabella di dominio ha `tenant_id NOT NULL` e la RLS attiva; nessuna query bypassa il tenant e l'applicazione non usa ruoli superuser.

- Processi di sistema che lavorano per tutti i tenant: mai disattivare la RLS. Si usa `ContestoWorker` (app.worker) con una policy dedicata solo sulla tabella tecnica che serve, documentata in un ADR.
