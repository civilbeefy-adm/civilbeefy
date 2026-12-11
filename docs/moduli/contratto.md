# Modulo Contratto (console di piattaforma)

> Stato: confermato dal titolare. Voce **1.3** di [roadmap.md](../roadmap.md). Riguarda solo la console `/console` (ADR 0010): il contratto commerciale di un'azienda cliente. Le aziende **non lo vedono mai**.

**Scopo.** Chi gestisce la piattaforma (i due amministratori) conserva per ogni azienda cliente il
contratto firmato (anche in più versioni) con titolo, note e date informative. Le condizioni economiche (prezzo, quota mensile, pagamenti) sono un modulo successivo e
separato.

## Dove stanno i dati
- **Metadati** nel database principale, in tabelle nuove con Row Level Security riservata alla
  piattaforma (`app.worker = 'platform-admin'`, come `tenants` e `licenses`): **nessuna policy per le
  aziende**. Chiavi esterne solo verso `tenants`.
- **File** in un **bucket S3 dedicato all'amministrazione** (contratti ora, altri documenti
  amministrativi in futuro), distinto dal bucket degli allegati
  ([ADR 0016](../decisioni/0016-archivio-allegati.md), per azienda) e da quello dei rilasci
  ([ADR 0024](../decisioni/0024-apk-su-storage-s3.md)). Mai nel database. Chiave dell'oggetto:
  `contratti/<tenant_id>/<id-contratto>/<id-versione>`.
- **Accesso ai file** solo con URL firmati di breve durata (10 minuti, come i rilasci), emessi dal
  backend a un amministratore di piattaforma autenticato. I byte non passano dall'API. L'URL non va
  nei log né nel registro.
- Variabili nuove `S3_AMMINISTRAZIONE_*` (decisione del titolare): `S3_AMMINISTRAZIONE_BUCKET` e
  una coppia di chiavi **valide solo per quel bucket** (`S3_AMMINISTRAZIONE_ACCESS_KEY`,
  `S3_AMMINISTRAZIONE_SECRET_KEY`; lettura, scrittura, eliminazione), come per i rilasci: le chiavi
  degli allegati non lo toccano. Stesso account S3 degli allegati: endpoint e regione sono quelli delle altre `S3_*` (confermato dal titolare), non servono variabili in più. Da aggiornare quando si arriva al codice: `infra/deploy/cloud/.env.example`,
  `compose.yml`, `prepare-server.sh`, workflow `prepare-server.yml`, `docs/deploy-cloud.md`.

## Entità e campi (proposta)
- **Contratto** (`tenant_contracts`): `id` (UUID v7), `tenant_id`, `title`, `signed_on` (data di
  firma), `starts_on` (decorrenza), `ends_on` (scadenza, vuota = a tempo indeterminato), `notes`,
  `created_at`, `created_by`, `updated_at`, `updated_by`.
- **Versione del file** (`tenant_contract_files`): `id`, `contract_id`, `tenant_id`, `storage_key`,
  `file_name`, `mime_type`, `size_bytes`, `sha256`, `uploaded_at`, `uploaded_by`, `uploaded_by_name`.
  La versione corrente è quella con `uploaded_at` più recente. Sostituire il file crea una nuova versione; le precedenti restano consultabili.
- `created_by`/`uploaded_by` sono il `sub` dell'amministratore; il nome si copia in
  `uploaded_by_name` perché il realm della piattaforma può cambiare.

## Regole
- **Più contratti per azienda** (base, addendum, rinnovo): un elenco. Il file si sostituisce
  caricando una **nuova versione**; le precedenti restano scaricabili.
- **Date** (firma, decorrenza, scadenza): facoltative e **solo informative**, ordinabili in elenco.
  Nessun avviso di scadenza, nessun effetto sulla licenza. `ends_on` non può precedere `starts_on`.
- **File: qualunque tipo, fino a 50 MB** (decisione del titolare). Poiché il tipo non è limitato, il
  tipo dichiarato dal client non è attendibile e non decide nulla: il download è sempre
  `Content-Disposition: attachment` con `Content-Type: application/octet-stream` (il file non si
  apre mai nel browser sul dominio dell'app). Dimensione e `sha256` si verificano alla conferma. Nessun
  antivirus (limite noto, ADR 0016).
- Caricamento in due passi: l'API emette un URL `PUT` firmato, il browser carica, poi conferma i
  metadati.
- Il contratto non si cancella dalla console e le versioni non si eliminano; un file sbagliato si
  corregge con una nuova versione. Si cancellano solo con l'eliminazione definitiva dell'azienda.
- Ogni operazione (creazione, modifica metadati, nuova versione, download) scrive in
  `platform_audit`: chi, quando, azienda, contratto; mai URL firmati né contenuto.

## Ciclo di vita dell'azienda
- **Sospesa / archiviata**: contratti e file si conservano
  ([anagrafica-azienda.md](anagrafica-azienda.md): «storico, pagamenti e contratti si conservano»).
- **Eliminata definitivamente** (decisione del titolare): i contratti si **cancellano** da S3 (prefisso
  `contratti/<tenant_id>/`) e dal database (cascata da `tenants`). Il bucket è separato, quindi
  `ArchivioAllegati` ([ADR 0031](../decisioni/0031-eliminazione-definitiva-azienda.md)) non lo tocca:
  serve un passo dedicato, idempotente, **prima** della cancellazione del tenant, con le chiavi di
  `S3_AMMINISTRAZIONE_*`. Resta solo la voce minima in `tenant_deletions`.

## Ruoli e permessi
Tutte le operazioni richiedono `platform:admin` (ruolo `platform-admin`, OTP obbligatoria). Nessun
permesso nuovo, nessuna funzionalità di piano. Senza token gli endpoint rispondono 401; un token di un dipendente verso `/api/platform/**` è
rifiutato (403).

## Schermate
- Scheda azienda, nuova scheda **Contratti**: elenco (titolo, firma, decorrenza, scadenza, ultima versione),
  azioni *Nuovo contratto*, *Scarica*, *Nuova versione del file*, storico delle versioni.
- Modulo contratto: metadati e caricamento del file.

## Offline
Nessuno: la console lavora solo online (`ConsoleApiService`).

## Fuori scopo (per ora)
Prezzi, quota mensile, fatturazione e pagamenti; avvisi di scadenza e rinnovo automatico; cancellazione di un singolo contratto o versione; firma elettronica; modelli di contratto e
generazione del documento; antivirus sui file (limite già noto, ADR 0016); ricerca nel testo dei PDF;
contratti visibili all'azienda.

## Note e dipendenze
Dipende da 1.2 (anagrafica azienda, console, `platform_audit`, eliminazione definitiva). Documenti
riservati: voce 🔐, `/security-review`, e livello pieno di `/code-review` (RLS nuova su file sensibili).
Il bucket dei contratti va nel piano di backup. Privacy: i contratti possono contenere dati personali
dei firmatari (`docs/privacy-gdpr.md`, registro dei trattamenti).

## Fatto quando
Migrazione con RLS riservata alla piattaforma, backend con test di integrazione (un'azienda non legge
le tabelle e riceve 401/403 sugli endpoint, conferma ripetuta idempotente, URL firmato solo per un
amministratore, dimensione verificata, eliminazione azienda con file S3), schermate della console,
variabili `S3_AMMINISTRAZIONE_*` in `.env.example`/`compose.yml`/`prepare-server.sh`/`prepare-server.yml`/
`docs/deploy-cloud.md`, voci in `docs/console-piattaforma.md`, `docs/database.md`,
`docs/privacy-gdpr.md`, ADR per bucket e scelte nuove.
