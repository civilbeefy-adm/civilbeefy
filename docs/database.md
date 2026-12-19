# Database: specifiche tecniche e contenuto

Su ogni installazione c'è **un solo server PostgreSQL 17** (container `db` del compose di
produzione, `infra/deploy/cloud/compose.yml`) con **due database** separati. I dati stanno nel
volume Docker `db-data`.

| Database | Chi lo usa | Contenuto |
|----------|------------|-----------|
| `civil_beefy` | l'API (Spring Boot) | dati dell'applicazione: aziende, licenze, utenti, notifiche, allegati, registri |
| `keycloak` | Keycloak 26 | identità: realm, utenti, ruoli, client, sessioni. Non è uno schema di `civil_beefy` |

Lo schema di `civil_beefy` è `public` ed è creato e aggiornato solo da Flyway
(`apps/api/src/main/resources/db/migration/`; la baseline è `V1`, oggi si arriva a `V31`). Lo storico delle migrazioni
è nella tabella `flyway_schema_history`, che l'applicazione non può leggere.

## Utenti del database

| Utente | Ruolo | Creato da | Password nel `.env` |
|--------|-------|-----------|---------------------|
| `civil_beefy` | proprietario dei database e superuser: migrazioni Flyway, `db-init`, backup | Postgres, al primo avvio del volume (`POSTGRES_USER`) | `POSTGRES_PASSWORD` |
| `civil_beefy_app` | utente dell'API a runtime: solo `SELECT/INSERT/UPDATE/DELETE`, senza DDL, **senza superuser e senza BYPASSRLS** | `db-init`, a ogni avvio | `DB_PASSWORD` |
| `keycloak` | proprietario del database `keycloak` | `db-init`, a ogni avvio | `KEYCLOAK_DB_PASSWORD` |

I privilegi di `civil_beefy_app` li concede la migrazione `V1`, **solo se il ruolo esiste già**
quando Flyway gira. Per questo `db-init` deve completarsi prima dell'avvio dell'API (lo garantisce
`depends_on` nel compose). Se i privilegi mancano, l'API risponde con
`permission denied for table …`: vedi «Ripristinare i privilegi».

## Tabelle di `civil_beefy`

| Tabella | Contenuto | Visibile a |
|---------|-----------|------------|
| `tenants` | le aziende clienti (e il tenant demo) | ogni azienda vede solo la propria riga; la console di piattaforma le vede tutte |
| `licenses` | piano, numero massimo di utenti, scadenza, funzioni incluse, quota mensile AI, firma delle licenze offline | come `tenants` |
| `platform_audit` | registro delle operazioni della console di piattaforma (chi, quando, su quale azienda, se riguarda un'azienda; mai password) | solo console di piattaforma |
| `tenant_profiles` | anagrafica fiscale dell'azienda: P.IVA (univoca), codice fiscale, email, SDI o PEC, indirizzo, note | console di piattaforma (`app.worker = 'platform-admin'`); dalla V20 ogni azienda legge e aggiorna (non inserisce né cancella) solo la propria riga, per il permesso `company:manage`; dalla V40 le chiavi S3 dei due loghi (`logo_vertical_key`, `logo_horizontal_key`) |
| `tenant_contacts` | referenti dell'azienda (persone fisiche), uno solo principale | come `tenant_profiles` |
| `tenant_contracts` | contratti delle aziende: titolo, date informative (firma, decorrenza, scadenza), note | come `tenant_profiles` |
| `tenant_contract_files` | versioni del file di un contratto (chiave S3, nome, dimensione, SHA-256, autore); il file sta nel bucket dell'amministrazione, mai nel database | come `tenant_profiles` |
| `platform_costs` | costi dell'attività inseriti a mano: data, importo, categoria, descrizione, azienda facoltativa (vuota = costo generale; eliminando l'azienda i suoi costi restano come generali) | come `tenant_profiles` |
| `platform_errors` | avvisi ed errori dell'API (livello, logger, modello del log senza valori, classe e stack trace senza messaggi, impronta, azienda e richiesta facoltative); conservati 30 giorni; `tenant_id` senza chiave esterna ([ADR 0034](decisioni/0034-errori-console-piattaforma.md)) | solo piattaforma: lettura `platform-admin`, scrittura e pulizia `error-log`; nessuna policy per le aziende |
| `tenant_deletions` | voce minima delle aziende eliminate definitivamente: id, ragione sociale, data e autore; senza chiave esterna, sopravvive alla cancellazione | come `tenant_profiles` |
| `tenant_pricing` | condizioni economiche dell'azienda, una riga per decorrenza (tariffa mensile per utente, IVA, sconto, mesi gratuiti, giorno di scadenza, prezzo di vendita); immutabile | come `tenant_profiles`; **senza chiave esterna** verso `tenants` ([ADR 0033](decisioni/0033-storico-economico-senza-chiavi-esterne.md)) |
| `tenant_payment_dues` | scadenze mensili (utenti fatturati, netto, IVA, lordo, annullata o aperta); lo stato di pagamento si calcola | come `tenant_pricing` |
| `tenant_payment_receipts` | incassi (lordi) e storni (importo negativo con `reverses_id` e motivo); immutabile | come `tenant_pricing` |
| `tenant_billing_state` | soglia di sospensione automatica per ritardo e date di sospensione/riattivazione | come `tenant_pricing` |
| `tenant_economic_holders` | ragione sociale e P.IVA delle aziende eliminate che hanno dati economici, per leggere lo storico | come `tenant_pricing` |
| `platform_email_outbox` | coda delle email agli amministratori della piattaforma (riepilogo giornaliero dei pagamenti, V29): destinatario, oggetto, testo, stato e tentativi, chiave anti-doppione; senza `tenant_id` ([ADR 0058](decisioni/0058-processo-giornaliero-pagamenti.md)) | solo piattaforma: scrittura `platform-admin`, invio `email-dispatcher`; nessuna policy per le aziende |
| `app_users` | rubrica degli utenti di ogni azienda, ricavata dai claim del token a ogni accesso | il proprio tenant |
| `audit_utenti` | registro delle operazioni dell'amministratore dell'azienda sugli utenti (mai password) | il proprio tenant |
| `user_imports`, `user_import_rows` | importazioni di utenti da file in background e esito di ogni riga (voce 2.11c; registro tecnico senza colonne di sincronizzazione) | il proprio tenant |
| `notifications` | notifiche e comunicazioni ai dipendenti | il proprio tenant |
| `notification_recipients` | destinatari di ogni notifica, con stato di lettura e presa visione | il proprio tenant |
| `email_deliveries` | coda di invio delle email delle notifiche | il proprio tenant; il processo di invio con il ruolo `email-dispatcher` |
| `ai_usage` | chiamate all'assistente AI: tenant, utente, modello, token, costo stimato; serve per la quota mensile | il proprio tenant |
| `tenant_roles`, `tenant_role_permissions`, `user_roles` | ruoli dell'azienda, permessi di ciascun ruolo e ruoli assegnati agli utenti (ADR 0035); il livello nella gerarchia è in `tenant_roles` (V19); `V8` aggiunge le versioni del modello per il riconciliatore | il proprio tenant |
| `audit_ruoli` | registro delle modifiche ai ruoli dell'azienda | il proprio tenant |
| `platform_notifications` | avvisi per la console, scritti quando un utente dell'azienda cambia i propri dati | console di piattaforma (legge e marca come lette); l'azienda può solo inserire l'avviso che la riguarda |
| `dashboard_preferences` | disposizione dei blocchi della Dashboard per utente (ordine, visibilità, dimensione) | il proprio tenant |
| `attachments` | metadati degli allegati (entità e record collegati, chiave di archiviazione, impronta SHA-256). I file stanno nel bucket S3, non qui | il proprio tenant |

Le tabelle di dominio hanno `tenant_id NOT NULL` e la **Row Level Security** attiva e forzata
(policy `tenant_isolation`): una connessione vede solo le righe del tenant dichiarato
nella sessione (`app.tenant_id`). Se il tenant non è impostato non passa nessuna riga.
Le tabelle sincronizzabili hanno anche `deleted_at` (cancellazione logica), `version`,
`created_by` e `updated_by`.

## Tabelle di dominio (cantieri e moduli)

Create dalle migrazioni `V10`–`V26` (`V27` rende facoltativo il codice dei cantieri); tutte con `tenant_id`, RLS forzata e colonne di sincronizzazione.
Le schede dei moduli in [moduli/](moduli/) spiegano le regole; qui solo cosa contiene ogni tabella.

| Modulo | Tabelle | Contenuto |
|--------|---------|-----------|
| Cantieri (`V10`, `V36`, `V37`) | `sites` | anagrafica, soglie del semaforo, nomine (responsabile di commessa, direttore, capocantiere) e personale esterno `contacts` (colonne JSONB; `V36` sposta RUP, DL, CSE e collaudatore dalle nomine al personale esterno; `V37` toglie RSPP e preposto); `manager_id` è il responsabile |
| Gantt (`V11`–`V14`) | `site_tasks`, `site_calendars`, `site_baselines` | attività del cantiere in gerarchia con ordine manuale, calendario lavorativo, baseline (fotografia del piano) |
| Maestranze (`V15`–`V16`, `V28`, `V32`–`V34`, `V38`–`V39`, `V45`) | `workers`, `work_hours`, `team_leader_history` (storico delle squadre, scritto da un trigger; `squadre` e `squadra_membri` tolte in V38) | personale (dipendenti, subappaltatori, cottimo) e ore per persona, cantiere e giorno (campi dell'operaio e del capocantiere separati, anche per la cassa integrazione con il motivo, V28; meteo della giornata indicato dall'operaio, `worker_weather`, V39; motivo dell'assenza del capocantiere, `absence_reason`, V45); squadre di cantiere come entità (V32–V34, ADR 0060, 0062, 0063), poi tolte: dalla V38 (ADR 0066) la squadra è il caposquadra con le persone che lo hanno come caposquadra, `caposquadra_di(azienda, persona)` ne dà l'id e `cantiere_persona(azienda, persona, giorno)` il cantiere del caposquadra (altrimenti quello della scheda); `group_key` e `assignee_teams` tornano sull'id del caposquadra; `team_leader_history` è lo storico (trigger `workers_storico_caposquadra`, non sincronizzata) |
| Rapportini (`V17`, `V23`, `V24`) | `daily_reports`, `daily_report_works`, `todo_tasks`, `todo_task_outcomes`, `daily_report_dictations` | rapportino del giorno e lavorazioni, lista da fare e suoi esiti, racconti a voce trascritti dall'IA |
| Materiali e DDT (`V18`) | `materials`, `delivery_notes`, `material_movements` | elenco materiali unico per azienda, documenti di trasporto (con le righe nella colonna JSONB `lines`), movimenti di carico e scarico per cantiere |
| Fornitori (`V44`, `V51`) | `suppliers`, `quote_requests`, `quote_request_events` | anagrafica delle aziende dell'Indagine di mercato (voce 1.18a): ragione sociale, `name_key` (nome normalizzato, unico tra le righe non cancellate, abbina le aziende scritte come testo negli altri moduli), categoria, partita IVA (11 cifre, unica), contatti, parole chiave, valutazione 0–5. L'elenco unico si calcola unendo queste righe ai nomi in `materials`, `delivery_notes`, `equipment`, `fuel_movements`, `workers`, `subcontract_sals`, `equipment_maintenance_invoices` e negli ordini di `quote_requests`. Richieste di offerta (`V51`, voce 1.18b): codice leggibile unico per azienda (`RDO-2612-K7QM`), stato tra sei passi e due uscite con `previous_status` per la riapertura, righe, aziende interpellate e offerte (prezzo unitario per riga) in tre colonne JSONB, azienda e data dell'ordine; `quote_request_events` è la storia (messaggi e passaggi di stato) |
| Attrezzature (`V21`–`V22`, `V30`, `V35`, `V42`, `V43`, `V46`, `V48`, `V50`) | `equipment`, `equipment_assignments`, `equipment_reports`, `equipment_hours`, `equipment_hours_settings`, `fuel_tanks`, `fuel_movements`, `equipment_maintenance_invoices` | parco, noleggi e acquisti; distribuzione sui cantieri; segnalazioni di guasti e manutenzioni; ore delle macchine (una riga per mezzo e giorno); registro gasolio: cisterne di cantiere e movimenti (carichi con prezzo al litro, rifornimenti dei mezzi con contaore, travasi tra due cisterne dello stesso cantiere con `target_tank_id` (`V48`); giacenza calcolata, mai sotto zero né oltre la capacità); tariffa del noleggio al giorno, a settimana o al mese (`V42`), costo a giorno lavorativo del calendario del cantiere; ore del caposquadra da confermare (`V43`: `approved_hours`, `approved_by`, `approved_at`; nei costi contano solo le ore confermate); fatture di manutenzione (`V46`: una riga JSONB per mezzo con tipo, imponibile, segnalazione chiusa e prossima manutenzione; indice GIN per la scheda del mezzo); come si segnano le ore dei mezzi su ogni cantiere (`V50`, `equipment_hours_settings`: una riga per cantiere con `id = site_id`, `mode` tra `daily`, `weekly`, `monthly`; senza riga vale `daily`; i totali si salvano comunque una riga per mezzo e giorno in `equipment_hours`) |
| Contabilità (`V25`–`V26`) | `site_costs`, `subcontract_sals`, `subcontract_sal_splits`, `subcontract_sal_delivery_notes`, `active_documents`, `site_statements`, `site_statement_rows` | costi industriali, SAL dei subappaltatori con ripartizioni e DDT collegati, documenti della contabilità attiva, situazione «a tutto il…» e sue righe |

Cosa **non** c'è nel database: password degli utenti dell'azienda (sono in Keycloak), file
degli allegati (nel bucket S3), pacchetti dell'app desktop e Android (nel bucket dei rilasci).

## Il database `keycloak`

Lo gestisce Keycloak con le sue tabelle: non toccarlo a mano. Contiene i realm:

| Realm | Per chi | Utenti |
|-------|---------|--------|
| `civil-beefy` | i dipendenti delle aziende clienti | creati dalla console di piattaforma o dall'amministratore dell'azienda |
| `piattaforma` | chi gestisce il servizio (console, ruolo `platform-admin`, OTP obbligatoria) | creati a mano in Keycloak ([primo accesso](console-piattaforma.md)) |
| `master` | amministrazione di Keycloak (utente `admin` del `.env`) | non eliminare: lo usa `keycloak-setup` |

I realm si importano dai file di `infra/keycloak/realm/` solo al **primo avvio** di Keycloak su un
database vuoto.

## Collegarsi con un client SQL (DataGrip)

Il database non è esposto su Internet. Si raggiunge con un tunnel SSH verso la macchina; dentro
Docker l'host è `db`, porta `5432`. Per cambiare permessi o struttura serve l'utente
`civil_beefy` (il proprietario), non `civil_beefy_app`.

## Ripristinare i privilegi di `civil_beefy_app`

Se l'API risponde `permission denied for table …` (di solito perché `V1` è stata applicata quando il
ruolo non esisteva), da `civil_beefy` sul database `civil_beefy`:

```sql
GRANT USAGE ON SCHEMA public TO civil_beefy_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO civil_beefy_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civil_beefy_app;
REVOKE ALL ON TABLE flyway_schema_history FROM civil_beefy_app;
```

Verifica: `SELECT has_table_privilege('civil_beefy_app', 'licenses', 'SELECT');` deve dare `true`.

## Backup e azzeramento

- Backup notturno di **entrambi** i database con `pg_dumpall` ([deploy-cloud.md](deploy-cloud.md), passo 11).
- Per ripartire da zero: workflow **Reinstalla da zero** (salva un dump in `backup/`, poi cancella il
  volume `db-data`, cioè dati dell'applicazione **e** utenti di Keycloak). Poi **Deploy**.
