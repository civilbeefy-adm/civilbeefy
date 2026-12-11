# Civil Beefy

**Civil Beefy** è un'applicazione aziendale multi-piattaforma e multi-tenant: un'unica base di codice per **web** (PWA),
**desktop** (Tauri, Windows) e **Android** (Tauri, APK) e **iOS** (Tauri, TestFlight), con funzionamento **offline** e
sincronizzazione verso un backend **Spring Boot** su **PostgreSQL**. Login e profili utente
con **Keycloak** (OIDC).

Il nome del prodotto è «Civil Beefy»; `civil-beefy` è il nome tecnico (repository, realm e client
Keycloak, immagini), `civil_beefy` quello del database e dei suoi ruoli, `it.civilbeefy` quello dei pacchetti
Java: non vanno cambiati, perché li usano configurazioni e token.

Questo repository è la **base** del prodotto: identità e utenti (Keycloak), multi-tenant con Row Level
Security, licenze e piani, console di piattaforma, notifiche, allegati, sincronizzazione offline,
assistente AI, app desktop e mobile, infrastruttura e documentazione. **Non contiene entità di dominio**
(anagrafiche, documenti, ecc.): si aggiungono seguendo il ricettario di [CLAUDE.md](CLAUDE.md). Nasce da
una copia della base di un progetto precedente, senza il suo storico.

Visione e scelte tecniche: [docs/architettura.md](docs/architettura.md) e [docs/decisioni/](docs/decisioni/).
Lavoro da fare, diviso in pull request: [docs/roadmap.md](docs/roadmap.md); un file per modulo in [docs/moduli/](docs/moduli/).
Database (utenti, tabelle, contenuto): [docs/database.md](docs/database.md).
Mappa del codice e ricettario per aggiungere un'entità: [CLAUDE.md](CLAUDE.md).

## Struttura

```
civil-beefy/
├── .github/workflows/   # CI (api, web) e deploy manuale (placeholder)
├── apps/
│   ├── api/             # Spring Boot 3.5, Java 21, Maven
│   ├── web/             # Angular 22 + Angular Material, PWA, Dexie (offline), oidc-client-ts
│   └── desktop/         # Tauri 2: app Windows e Android che incapsulano la build web
├── infra/
│   ├── docker/          # compose per lo sviluppo locale, Dockerfile web, nginx
│   └── keycloak/        # realm "civil-beefy" (configurazione come codice) e utenti demo
├── docs/
│   ├── architettura.md
│   ├── roadmap.md       # lavoro da fare, una voce = una pull request
│   ├── moduli/          # un file piccolo per modulo (scopo, entità, permessi, schermate)
│   └── decisioni/       # ADR
├── .claude/
│   ├── hooks/           # hook SessionStart: contesto della sessione (branch, PR, roadmap, Flyway)
│   └── settings.json    # permessi di progetto e registrazione degli hook
├── CLAUDE.md            # regole per le sessioni di Claude Code
└── README.md
```

### Backend (`apps/api/src/main/java/it/civilbeefy/api`)

Monolite modulare: un pacchetto per modulo, in italiano, con dipendenze solo verso il basso (orchestrazione → dominio → trasversali → sicurezza → fondamenta), verificate da `ArchitetturaModulareTest` ([ADR 0023](docs/decisioni/0023-monolite-modulare-nomi-italiani.md)).

| Modulo | Contenuto |
|--------|-----------|
| `accesso/`      | ruoli d'azienda nel database → permessi (`PermessiDaDatabase`), catalogo dei permessi autoregistrante (`ContributoCatalogo`, `GET /api/permissions/catalog`, [ADR 0035](docs/decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md)), `GET /api/me` (profilo utente) |
| `tenant/`   | `ContestoTenant`, `TenantFilter` (tenant dal JWT), `DataSourceTenant` (imposta `app.tenant_id` sulla connessione) |
| `licenze/` | `Abilitazioni`, `AbilitazioniService`, `VerificatoreLicenze` (licenze offline Ed25519), `GET /api/entitlements` |
| `allegati/` | allegati ([ADR 0016](docs/decisioni/0016-archivio-allegati.md)): metadati soltanto, mai i byte — `POST /api/attachments/upload-url` ed `.../{id}/download-url` emettono URL firmati verso l'archivio compatibile S3 (MinIO in sviluppo); `PUT /api/attachments/{id}` conferma i metadati dopo il caricamento, idempotente |
| `notifiche/` | notifiche e comunicazioni ai dipendenti, presa visione, rubrica, invio email (`InviatoreEmail`) |
| `sincronizzazione/`      | `GET /api/sync/changes`: sincronizzazione incrementale lato server, cursore per entità (`updated_at` + id) e tombstone; ogni nuova entità si aggiunge in `SincronizzazioneService`; applicato lato client da `pullChanges` |
| `piattaforma/` | console di piattaforma (`/api/platform/**`, [ADR 0010](docs/decisioni/0010-console-piattaforma.md)): aziende, licenze, utenti, anagrafica e referenti, archiviazione ed eliminazione definitiva ([ADR 0031](docs/decisioni/0031-eliminazione-definitiva-azienda.md)), orchestrazione dei contratti |
| `contratti/` | contratti delle aziende (solo console): metadati e archivio S3 dedicato con URL firmati ([ADR 0032](docs/decisioni/0032-contratti-bucket-amministrazione.md)) |
| `economia/` | condizioni economiche, scadenze e incassi delle aziende (solo console, [ADR 0033](docs/decisioni/0033-storico-economico-senza-chiavi-esterne.md)): storico immutabile, stato calcolato, riepilogo per la dashboard |
| `preferenzedashboard/` | preferenze della Dashboard per utente (voce 1.8b): `GET /api/dashboard/preferences`, `PUT`/`DELETE …/{id}`; tabella `dashboard_preferences` con RLS, layout JSON validato (max 20 KB), solo il proprio dato |
| `cruscotto/` | numeri della Dashboard (voce 1.8d, [ADR 0048](docs/decisioni/0048-numeri-della-dashboard.md)), sola lettura e senza tabelle: `GET /api/dashboard/today` (Operativa di oggi), `/daily-reports-today`, `/attendance`, `/deadlines`, `/equipment-reports`, `/sites-status` (semaforo, costi solo con `home-costi:view`), `/numbers` (`home-numeri:view`), `/operating-costs?from=&to=` (`home-costi:view`); ogni endpoint con il permesso del blocco e l'ambito dei cantieri |
| `cantieri/` | cantieri e nomine (voce 1.9): `GET /api/sites`, `PUT`/`DELETE …/{id}`; tabella `sites` con RLS, permessi per sezione `cantieri-*`, ambito «assegnati» per responsabile (`AmbitoCantieri`); Gantt (voce 1.10): `GET /api/site-tasks?siteId=`, `PUT`/`DELETE …/{id}`, tabella `site_tasks` con RLS (sottoattività, milestone, collegamenti FS/SS/FF/SF con ritardo, colore, responsabile), calendario lavorativo `GET`/`PUT /api/site-calendars/{siteId}` (tabella `site_calendars`), baseline `GET`/`PUT`/`DELETE /api/site-baselines` (tabella `site_baselines`), permessi `gantt-diagramma:*` e `gantt-confronto:*` |
| `maestranze/` | elenco personale (voce 1.12a): `GET /api/workers`, `PUT`/`DELETE …/{id}`; tabella `workers` con RLS (ditta, subappalto, cottimo, costo orario, caposquadra, cantiere su cui è impegnata, utente collegato), permessi `maestranze-elenco:*`. Ore del giorno (1.12b-d): `GET /api/work-hours/mine`, `/team`, `?siteId=`, `PUT`/`DELETE /api/work-hours/{id}`; tabella `work_hours` (ore dell'operaio e del capocantiere separate, conferma, cassa integrazione), foto come allegati `work_hours` (ADR 0042) |
| `rapportini/` | rapportino del giorno (voce 1.13a, ADR 0043): `GET /api/daily-reports/day?siteId=&date=` (presenti dalle ore del giorno per squadra e ditta, senza costi), `GET /api/daily-reports?siteId=&from=&to=` (archivio), `PUT /api/daily-reports/{id}` (meteo, note, chiusura con fotografia dei presenti e riapertura), `PUT`/`DELETE /api/daily-report-works/{id}` (lavorazioni per gruppo); tabelle `daily_reports` e `daily_report_works` con RLS, permessi `rapportini-giorno:*` e `rapportini-archivio:view`; racconti a voce (1.13b, ADR 0047): `PUT`/`DELETE /api/daily-report-dictations/{id}`, `POST …/{id}/transcribe` e `…/{id}/sort` (trascrizione e proposta di smistamento con IA, audio WAV come allegato cancellato alla chiusura); lista da fare (1.13c): `GET /api/todo-tasks?siteId=&date=`, `/mine?date=`, `PUT`/`DELETE /api/todo-tasks/{id}`, `PUT /api/todo-task-outcomes/{id}` con notifiche; tabelle `daily_report_dictations`, `todo_tasks`, `todo_task_outcomes` con RLS |
| `materiali/` | elenco materiali e DDT (voce 1.14a, ADR 0044): `GET`/`PUT`/`DELETE /api/materials` (unico per azienda, costo solo con `materiali-elenco:view`), `GET /api/delivery-notes` (paginato), `/mine`, `/wbs?siteId=`, `GET`/`PUT`/`DELETE /api/delivery-notes/{id}` (DDT con le righe in JSONB; `confirmed` scrive i movimenti e un nuovo salvataggio li sostituisce); tabelle `materials`, `delivery_notes`, `material_movements` con RLS; foto come allegati `delivery_notes` con controllo di riga; materiale usato (voce 1.14c, ADR 0046): `GET`/`PUT`/`DELETE /api/material-movements` (solo scarichi), giacenza nell'elenco |
| `attrezzature/` | attrezzature (voce 1.16, ADR 0046): `GET`/`PUT`/`DELETE /api/equipment` (parco, noleggi e acquisti; costi solo con i permessi di parco o noleggi), `PUT /api/equipment-assignments/{id}` (carica dal parco sul cantiere, 0 = scarica), `GET`/`PUT`/`DELETE /api/equipment-reports` (segnalazioni con foto e notifiche); tabelle `equipment`, `equipment_assignments`, `equipment_reports` con RLS |
| `contabilita/` | contabilità (voci 1.17a-b, [ADR 0049](docs/decisioni/0049-contabilita-costi-industriali-e-sal-subappaltatori.md)): `GET /api/accounting/industrial-costs?siteId=&from=&to=` (costi industriali calcolati, con SG % e utile %), `GET`/`PUT /api/site-contract-data` (spese generali, utile, giorni di pagamento), `GET`/`PUT`/`DELETE /api/site-costs` (costi a mano), `GET`/`PUT`/`DELETE /api/subcontract-sals` (SAL dei subappaltatori con lucchetto: conferma, sblocco e pagamento con `accounting:approve`, 409 sui confermati); tabelle `site_costs`, `subcontract_sals`, `subcontract_sal_splits`, `subcontract_sal_delivery_notes` con RLS. Voci 1.17c-d ([ADR 0050](docs/decisioni/0050-contabilita-attiva-e-situazione-cantiere.md)): `GET`/`PUT`/`DELETE /api/active-documents` (SAL, fatture, liste in economia, riserve, accordi bonari, incassi con `accounting:approve`), `GET`/`PUT`/`DELETE /api/site-statements` (situazione «a tutto il…» con lucchetto e fotografia dei numeri), `GET /api/accounting/statement-figures` (A1, A4, P1 automatici); tabelle `active_documents`, `site_statements`, `site_statement_rows` con RLS |
| `registroerrori/` | errori dell'API nella console, solo lettura ([ADR 0034](docs/decisioni/0034-errori-console-piattaforma.md)); la raccolta sta in `osservabilita/` |
| `utenti/` | gestione degli utenti da parte dell'azienda (`/api/users/**`, permesso `users:manage`, [ADR 0027](docs/decisioni/0027-gestione-utenti-da-parte-dell-azienda.md)) |
| `identita/` | isola l'unico accesso specifico a Keycloak (utenti e ruoli delle aziende); usato da `piattaforma/` e `utenti/` |
| `condiviso/`, `errori/`, `configurazione/` | `PaginaDto` (risposta delle liste), `GestoreErroriApi` (eccezioni → `application/problem+json`), configurazione trasversale (sicurezza, CORS, orologio) |
| `ia/`        | `ProviderIa`, `StrumentoIa`, `ProviderIaNullo` (503), quota mensile, `POST /api/ai/chat` |
| `demo/`      | `PopolatoreTenantDemo` con `reset()` |
| `salute/`    | `GET /api/health` (liveness pubblico) |
| `osservabilita/` | Log JSON con `tenant_id`/`request_id` (`ContestoLogRichiestaFilter`), `GET /actuator/prometheus`, avviso email sulla salute (`AllarmiSaluteWatchdog`), raccolta di `WARN`/`ERROR` per la console (`RegistroErroriAppender`) — [ADR 0022](docs/decisioni/0022-osservabilita.md); in produzione Loki, Alloy, Prometheus e Grafana (`/grafana`, solo rete amministrativa) raccolgono e mostrano log e metriche — [ADR 0037](docs/decisioni/0037-log-e-metriche-loki-prometheus-grafana.md) |

### Frontend (`apps/web/src/app`)

| Cartella                   | Contenuto |
|----------------------------|-----------|
| `core/configurazione`              | configurazione a runtime da `config.json` (URL API e Keycloak); nell'app desktop dal server scelto dall'utente |
| `core/autenticazione`                | login OIDC (Authorization Code + PKCE), `authGuard`, interceptor del token |
| `core/profilo`             | profilo, ruoli e permessi (`GET /api/me`), `*appHasPermission`, `permissionGuard` |
| `core/abilitazioni`        | funzionalità del piano, `*appHasFeature`, `featureGuard` |
| `core/sincronizzazione`                | outbox: `enqueue`, `flush` (invio al server), `pullChanges` (ricezione, con cursore in `syncState`) |
| `core/notifiche`       | notifiche dell'utente, campanella con contatore |
| `db/`                      | `DbLocale` (Dexie): `outbox`, `syncState`, `meta`, `notifications`, `attachments`, `pendingUploads`, `fileCache`; le tabelle delle entità di dominio si aggiungono con una nuova `version()` |
| `features/`                | `autenticazione` (accesso), `server` (app desktop), `desktop` (download), `cantieri` (elenco e scheda), `gantt` (cronoprogramma), `maestranze` (elenco personale, le mie ore, la mia squadra, ore del cantiere), `rapportini` (rapportino del giorno con «Detta o scrivi tutto», lista da fare, archivio), `materiali` (carica DDT, DDT e scheda, elenco materiali, materiale usato), `attrezzature` (parco, inventario, noleggi, segnalazioni), `contabilita` (costi industriali, contabilità passiva), `dashboard` (pagina iniziale a blocchi per permessi, ADR 0040), `profilo`, `utenti`, `notifiche`, `comunicazioni`, `allegati`, `assistente`, `console` (piattaforma), `privacy`; una cartella per ogni pagina di dominio |
| `shared/`                  | utilità (UUID v7) |

## Prerequisiti

| Serve per | Cosa installare (Windows, PowerShell) |
|-----------|----------------------------------------|
| tutto | Git |
| database, Keycloak, email di prova | **Podman** (`winget install RedHat.Podman`, poi `podman machine init`) e **podman-compose** (`winget install Python.Python.3.13`, poi in un nuovo terminale `pip install podman-compose`) |
| API | **Java 21** (JDK), ad esempio `winget install EclipseAdoptium.Temurin.21.JDK`. Maven non serve: c'è il wrapper `mvnw.cmd` |
| web | **Node.js 22** (`winget install OpenJS.NodeJS.LTS` o la versione 22 dal sito) |
| MSI dell'app desktop | **Rust** (`winget install Rustlang.Rustup`, poi `rustup default stable-msvc`) e **Microsoft C++ Build Tools** con il carico «Sviluppo di applicazioni desktop con C++»; funzionalità facoltativa di Windows **VBSCRIPT** attiva |

Su macOS e Linux gli stessi strumenti si installano con `brew` o con i pacchetti della distribuzione.
Docker non serve: va bene anche al posto di Podman (sostituisci `podman-compose` con `docker compose`).

## Avvio locale (passo passo)

Guida completa, con la modalità «tutto in container» e i problemi frequenti:
[docs/avvio-locale.md](docs/avvio-locale.md). Qui la sequenza per sviluppare. I comandi sono per
PowerShell; su macOS/Linux usa `./mvnw` al posto di `.\mvnw.cmd`.

### 1. Servizi di supporto (database, Keycloak, email)

La prima volta, dalla radice del repository:

```bash
cd infra/docker
copy .env.example .env
```

(su macOS/Linux: `cp .env.example .env`). Poi, ogni volta (su Windows e macOS prima `podman machine start`):

```bash
cd infra/docker
podman-compose up -d
podman-compose ps
```

Devono risultare attivi `db`, `keycloak` e `mailpit`; `db-init` compare come terminato
(`Exited (0)`): crea il ruolo del database con cui si collega l'API. Keycloak è pronto dopo circa
un minuto.

### 2. API

In un nuovo terminale:

```bash
cd apps/api
.\mvnw.cmd spring-boot:run
```

Al primo avvio applica le migrazioni e crea l'azienda demo. È pronta quando il log mostra
`Started CivilBeefyApiApplication`; verifica: <http://localhost:8080/api/health> → `{"status":"ok"}`.

### 3. Web

In un altro terminale:

```bash
cd apps/web
npm ci
npm start
```

`npm ci` serve la prima volta e dopo ogni `git pull`. Quando compare `Local: http://localhost:4200/`
apri **<http://localhost:4200>** e accedi con un utente demo (password `demo-password`):

| Utente | Ruolo | Cosa vede |
|--------|-------|-----------|
| `admin.demo` | Amministratore | tutto, comprese le comunicazioni ai dipendenti |
| `operatore.demo` | Operatore | notifiche, allegati, assistente |
| `lettore.demo` | Consultazione | notifiche e allegati in sola lettura |

Email inviate dall'app: <http://localhost:8025>. Console di Keycloak: <http://localhost:8180/admin>
(`admin` / `admin`).

`npm start` inoltra `/api` all'API su `localhost:8080` (`apps/web/proxy.conf.json`). La configurazione
della web app in sviluppo è in `apps/web/public/config.json`.

### 4. MSI dell'app desktop

Con le dipendenze della web già installate (`npm ci` in `apps/web`), da un terminale:

```bash
cd apps/desktop
npm ci
npm run build -- --bundles msi
```

La prima build richiede 10–15 minuti (compilazione Rust e download di WiX). Il file è in
`apps/desktop/src-tauri/target/release/bundle/msi/Civil Beefy_<versione>_x64_it-IT.msi`.
Senza `--bundles msi` viene creato anche il setup `.exe`.

All'installazione l'MSI non è ancora firmato: SmartScreen chiede *Ulteriori informazioni* →
*Esegui comunque*. Al primo avvio indica il server (in locale `http://localhost:4200`). Dettagli,
modalità sviluppo (`npm run dev`) e problemi frequenti: [apps/desktop/README.md](apps/desktop/README.md).
In alternativa l'installer già pronto si scarica dalla pagina `/app-desktop` di un server installato,
oppure da GitHub → Actions → **Pubblica desktop** (o **CI Desktop** per una PR) → artifact
`civil-beefy-desktop-windows`.

### Fermare tutto

`Ctrl+C` nei terminali di API e web, poi da `infra/docker`: `podman-compose down`
(con `down -v` si cancellano anche i dati del database).

### Accesso al database con un client SQL

Host `127.0.0.1`, porta `5432`, database `civil_beefy`, utente `civil_beefy`, password `civil_beefy`.
Con l'utente `civil_beefy_app` la Row Level Security nasconde tutto finché non imposti il tenant:
`SET app.tenant_id = '00000000-0000-7000-8000-00000000de00';` (tenant demo).

### Problemi frequenti

- **L'API si ferma con `password authentication failed`**: il ruolo del database non è stato creato
  o ha un'altra password. Controlla che `db-init` sia `Exited (0)` (`podman-compose ps`, log con
  `podman-compose logs db-init`) e rilancia `podman-compose up -d`: `db-init` riallinea la password al `.env`.
- **Pagina di accesso con «Servizio di accesso non raggiungibile»**: Keycloak non è avviato
  o non è su `localhost:8180`.
- **Dopo il login torna un errore di redirect di Keycloak**: `CIVIL_BEEFY_WEB_URL` di Keycloak
  non coincide con l'indirizzo della web app (`http://localhost:4200`).
- Altri casi (porte occupate, password del database, cache del browser): [docs/avvio-locale.md](docs/avvio-locale.md).

## Immagine web e configurazione

L'immagine web (`infra/docker/web.Dockerfile`, nginx) genera `config.json` all'avvio dalle variabili
`WEB_API_URL`, `OIDC_AUTHORITY`, `OIDC_CLIENT_ID`, `BRAND_*` e `LEGAL_*` (link a informativa privacy e
condizioni d'uso): la stessa immagine si installa presso
clienti diversi senza ricompilare. nginx inoltra `/api` all'API con gli header `X-Forwarded-*`, che
l'API usa per riconoscere l'indirizzo pubblico.

## Build e test

### API

```bash
cd apps/api
./mvnw -B verify          # build + test (i test di integrazione richiedono Docker o Podman)
```

Con Podman, Testcontainers va puntato al socket di Podman (`DOCKER_HOST`) con
`TESTCONTAINERS_RYUK_DISABLED=true`. Senza container girano solo i test unitari:
`./mvnw test -Dtest='VerificatoreLicenzeTest,SaluteControllerTest,RuoloAutoritaConverterTest'`.

### Web

```bash
cd apps/web
npm ci
npm run build             # build di produzione in dist/web/browser
npm test -- --watch=false # test unitari (Vitest)
npm run lint                  # ESLint (angular-eslint), bloccante in CI
npm run format:check          # Prettier: controllo; `npm run format` riformatta
# Budget bundle: `angular.json` (iniziale 700 kB avviso, 900 kB errore) e stili per componente
```

### Desktop (Windows) e Android

```bash
cd apps/desktop
npm install
npm run dev                          # finestra desktop collegata a ng serve (sviluppo)
npm run build                        # installer .msi e .exe in src-tauri/target/release/bundle/
npm run tauri -- android dev         # app Android su emulatore o telefono (sviluppo)
npm run tauri -- android build --apk # APK firmato (serve key.properties, vedi sotto)
```

I comandi Android richiedono l'SDK Android con un NDK (`ANDROID_HOME`, `NDK_HOME`) e i target
Rust `aarch64-linux-android` e simili; l'APK già pronto si scarica dalla pagina `/app-desktop`
di un server installato (arriva dallo storage S3 dei rilasci, ADR 0024), oppure da GitHub → Actions →
**Pubblica APK** (o **CI Android** per una PR) → artifact `civil-beefy-android-apk`.

L'installer è unico per tutti i clienti: al primo avvio chiede l'indirizzo del server.
Gli utenti scaricano installer e APK dalla pagina **`/app-desktop`** del server («App per Windows
e Android», link nella pagina di accesso e nel menu utente):
vedi [apps/desktop/README.md](apps/desktop/README.md#distribuire-lapp-agli-utenti-pagina-di-download).
Dettagli, prerequisiti e cose da fare prima della vendita (firma, aggiornamenti):
[apps/desktop/README.md](apps/desktop/README.md).

## Aspetto grafico e marchio

Interfaccia con **Angular Material** (gratuita, MIT), pensata per il PC: barra superiore con logo
e menu laterale. Scelta e alternative: [ADR 0006](docs/decisioni/0006-interfaccia-angular-material.md).

- **Logo e colori del prodotto**: `apps/web/public/branding/logo.svg` e palette generata dal
  colore principale `#0B5C8E` e di accento `#F2B300`, il giallo del logo (procedura in [apps/web/README.md](apps/web/README.md)). Il simbolo a celle
  esagonali è usato anche come icona della scheda del browser, della PWA e dell'app desktop.
- **Marchio di un cliente** senza ricompilare: `branding` in `config.json` (nome, logo, colore
  principale e di accento) o, con Docker, `BRAND_NAME`, `BRAND_LOGO_URL`, `BRAND_PRIMARY_COLOR`,
  `BRAND_ACCENT_COLOR`. Vale anche per le **pagine di accesso** (Keycloak sullo stesso dominio legge lo
  stesso `config.json`): nessun segno di Keycloak, solo nome, logo e colori dell'installazione.
- Font (Inter) e icone (Material Symbols) sono inclusi nell'app: niente Google Fonts.

## Utenti, ruoli e permessi

- La pagina di login di Keycloak usa il tema `civil-beefy`, con logo, colore e font dell'applicazione
  (`infra/keycloak/themes/civil-beefy`; tema per un cliente: [infra/keycloak/README.md](infra/keycloak/README.md)).
- Utenti e ruoli si gestiscono in Keycloak (realm `civil-beefy`); ogni utente ha l'attributo
  `tenant_id` (azienda). Guida per chi amministra (utenti, ruoli, nuove aziende e licenze):
  [docs/gestione-utenti-e-aziende.md](docs/gestione-utenti-e-aziende.md); dettagli tecnici:
  [infra/keycloak/README.md](infra/keycloak/README.md).
- I ruoli dell'azienda si gestiscono dall'app: pagina **Utenti → Permessi per ruolo** (`roles:manage`) e selettore
  multiplo dei ruoli nella pagina **Utenti** (un utente può averne più d'uno). Stanno nel database
  ([ADR 0035](docs/decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md)); Keycloak non ha ruoli. L'azienda ha Amministratore di Sistema, Proprietà, Manager, Amministrativo, Capocantiere, Caposquadra, Operaio e Subappaltatore / Cottimista; nella pagina «Permessi per ruolo» ogni voce di menu ha una casella e la scelta Consultazione / Modifica, e un organigramma interattivo in cima mostra e modifica la gerarchia dei ruoli, con l'Amministratore di Sistema fuori dai livelli (`PUT /api/roles/hierarchy`, colonna `hierarchy_level`, V19; solo organizzativa, non cambia i permessi).
- Il ruolo di sistema `admin` ha tutto il catalogo; gli altri ruoli concedono i permessi scelti dall'azienda (modelli in `ModelliRuolo`). Permessi principali:

| Permesso | ruolo di sistema (`admin`) |
|----------|:-----:|
| `assistant:use` — usare l'assistente (se incluso nel piano) | ✓ |
| `notifications:send` — inviare comunicazioni ai dipendenti e vederne la presa visione | ✓ |
| `users:manage` — gestire gli utenti dell'azienda ([ADR 0027](docs/decisioni/0027-gestione-utenti-da-parte-dell-azienda.md)) | ✓ |
| `attachments:read` — consultare gli allegati, se si può leggere anche l'entità a cui sono appesi | ✓ |
| `attachments:write` — aggiungere e rimuovere allegati, se si può scrivere anche l'entità a cui sono appesi | ✓ |
| `<voce>:view` / `<voce>:edit` — **ogni voce di menu e sottomenu** (es. `cantieri-elenco`, `maestranze-ore`): la vede / la può anche modificare; elenco in `VociMenu.java`. Il ruolo di sistema le ha tutte | ✓ |
| `roles:manage` — gestire ruoli e assegnazioni dell'azienda (`/api/roles`, [ADR 0035](docs/decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md); per impostazione solo il ruolo di sistema; distinta da `users:manage`) | ✓ |

Ogni entità di dominio aggiunge i propri permessi `<entità>:read` e `<entità>:write` con un `ContributoCatalogo` (vedi il
ricettario in [CLAUDE.md](CLAUDE.md)) e li concede ai modelli di ruolo giusti in `ModelliRuolo`.

## Console di piattaforma

Su `https://<dominio>/console` chi gestisce il servizio crea le aziende, ne gestisce licenze e utenti
(password provvisoria mostrata una volta), le sospende o riattiva e consulta il registro delle
operazioni. Login separato (realm Keycloak `piattaforma`) con **OTP obbligatoria**: i dipendenti delle
aziende non possono entrarci, e l'API `/api/platform/**` rifiuta i loro token. Facoltativo:
`ADMIN_ALLOWED_IPS` limita l'accesso a reti note. Guida: [docs/console-piattaforma.md](docs/console-piattaforma.md) ·
[ADR 0010](docs/decisioni/0010-console-piattaforma.md). In locale: <http://localhost:4200/console>, utente
`admin.piattaforma` / `piattaforma-demo-2026` (al primo accesso configura l'OTP).

## Privacy e GDPR

- Solo **cookie tecnici** (accesso): nessun banner di consenso; informativa nella pagina pubblica
  `/privacy`, con i link ai documenti del titolare (`LEGAL_PRIVACY_URL`, `LEGAL_TERMS_URL`).
- I dati salvati nel browser per l'uso offline appartengono a un solo utente e si cancellano
  all'uscita o se accede un altro utente.
- Keycloak registra gli accessi (90 giorni) e le operazioni degli amministratori.
- Ruoli GDPR, obblighi di chi vende il servizio (DPA, registro, data breach), diritti degli
  interessati e cosa manca: [docs/privacy-gdpr.md](docs/privacy-gdpr.md) ·
  [ADR 0008](docs/decisioni/0008-privacy-dati-sul-dispositivo.md).

## Notifiche e comunicazioni

Dettagli: [ADR 0005](docs/decisioni/0005-notifiche.md).

- **Dipendenti**: campanella con il numero di notifiche (in alto nella home), elenco in *Notifiche*;
  le comunicazioni che richiedono la **presa visione** si confermano con un pulsante e restano
  segnalate in home finché non sono confermate.
- **Amministratori**: *Comunicazioni ai dipendenti* → titolo, testo, destinatari (tutta l'azienda,
  un ruolo, una persona), presa visione, invio anche per email; per ogni comunicazione il report
  di chi l'ha letta, chi ha confermato e lo stato dell'email.
- **Sistema**: i moduli di Civil Beefy creano notifiche con `NotificaService`.
- Le persone compaiono tra i destinatari dopo il loro primo accesso; chi entra dopo l'invio riceve
  comunque le comunicazioni con presa visione indirizzate alla sua azienda o al suo ruolo.
- Email: in sviluppo Mailpit; in produzione `EMAIL_ENABLED=true`, `SPRING_MAIL_HOST`,
  `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD`, `MAIL_FROM`, `APP_PUBLIC_URL`;
  `EMAIL_INCLUDE_BODY=false` per inviare solo titolo e link.

### Provare le notifiche in locale

1. Avvia lo stack locale ([docs/avvio-locale.md](docs/avvio-locale.md)): Mailpit è già compreso.
   Dopo aver aggiornato il codice riavvia l'API: le migrazioni creano le tabelle mancanti.
2. Per avere la comunicazione di benvenuto del tenant demo serve un database nuovo (il seeder la
   crea solo insieme al tenant): da `infra/docker`, `podman-compose --profile app down -v` e poi di
   nuovo `podman-compose up -d` (cancella i dati di prova). In alternativa salta al punto 4 e inviane una tu.
3. Accedi come `operatore.demo`: in home compaiono la campanella con il numero e il banner
   «Hai 1 comunicazione da confermare». Aprila e premi *Confermo di aver letto e compreso*.
4. In una **finestra anonima** (o un altro browser, per non condividere la sessione) accedi come
   `admin.demo` → *Comunicazioni ai dipendenti*: scegli destinatari, *Richiedi la presa visione*,
   *Invia anche per email* → *Invia*.
5. Accedi come destinatario (es. `lettore.demo` per il ruolo Consultazione) e conferma.
   Chi accede per la prima volta dopo l'invio riceve comunque le comunicazioni con presa visione.
6. Come `admin.demo` apri la comunicazione: report con lettura, presa visione ed email per persona.
7. Le email sono su <http://localhost:8025> (Mailpit); il link porta alla notifica nel portale.

La campanella si aggiorna ogni minuto: per vedere subito una notifica appena inviata ricarica la pagina.

## Sessioni di lavoro (Claude Code)

L'hook `SessionStart` in `.claude/hooks/session-start.sh`, registrato in `.claude/settings.json`,
stampa all'avvio di ogni sessione il contesto minimo per cominciare: branch e scostamento da
`origin/main`, pull request aperta su quel branch (REST di GitHub via `gh`), prima voce non
completata di [docs/roadmap.md](docs/roadmap.md) e primo numero Flyway libero
([ADR 0013](docs/decisioni/0013-numerazione-migrazioni.md)).

Sta sotto le dieci righe di proposito: quello che stampa occupa contesto a ogni sessione. Non
installa niente, non scrive niente e non fa `fetch`; se GitHub non è raggiungibile o manca `gh`, la
riga della PR dice solo che non è stata verificata. Su `source: resume` non stampa nulla, perché la
sessione riprende con il suo contesto.

```bash
echo '{"source":"startup"}' | .claude/hooks/session-start.sh   # prova a mano
```

## CI e deploy

- `ci-api.yml`: build e test dell'API; catena di fornitura: scansione delle vulnerabilità delle
  dipendenze (Trivy, bloccante) ed elenco delle licenze (artifact).
- `ci-web.yml`: build di produzione, test e build dell'immagine web (amd64 e arm64); catena di
  fornitura: `npm audit` (bloccante), scansione dell'immagine (Trivy, solo segnalazione) ed elenco
  delle licenze (artifact).
- `dependabot.yml`: aggiornamenti settimanali di npm (`apps/web`), Maven (`apps/api`), GitHub
  Actions e delle immagini Docker di base.
- `ci-desktop.yml`: installer Windows dell'app desktop sulle pull request (artifact `civil-beefy-desktop-windows`,
  non ancora firmato); su `main` lo richiama `pubblica-desktop.yml`, che lo carica nel bucket S3 dei rilasci.
- `android.yml`: APK Android firmato sulle pull request (artifact `civil-beefy-android-apk`);
  su `main` lo richiama `pubblica-apk.yml`, che lo carica nel bucket S3 dei rilasci.
  Installer e APK non sono nell'immagine web: li scarica la pagina `/app-desktop` con URL firmati
  dall'API ([ADR 0024](docs/decisioni/0024-apk-su-storage-s3.md)).
Il flusso di un rilascio:

```
merge su main ─▶ Release immagini ─┬─ immagini API e web (amd64, arm64)
                                   ├─ approvazione: issue «Rilascio pronto» ─▶ ⏸ commenti /deploy (entro 30 min)
                                   └─ deploy ─▶ installazione e verifica
                                                  └─ se riuscito: pubblica-app ─┬─▶ Pubblica APK ──── android (APK firmato) ─▶ bucket dei rilasci
                                                                                 └─▶ Pubblica desktop ─ windows (installer) ──▶ bucket dei rilasci
```

L'app per Windows e Android si pubblica **dopo un deploy riuscito**, quindi già approvato: il job
`pubblica-app` di Deploy avvia **Pubblica APK** e **Pubblica desktop** per lo stesso commit installato,
e l'app nello storage resta allineata al server, anche in un ritorno indietro. Sono esecuzioni
separate: una build lenta o fallita non rende rosso il deploy. Si possono avviare anche a mano da
Actions (per la prima pubblicazione o per riprovare).

L'approvazione avviene **nello stesso run**: un'issue ti avvisa (email e notifica) e il deploy parte
quando commenti `/deploy` (`/annulla` per rifiutare). I *Required reviewers* degli environment, nei
repository privati, richiedono GitHub Enterprise; questo li sostituisce. Senza risposta entro 30 minuti
la richiesta scade e si può sempre lanciare **Deploy** a mano ([ADR 0009](docs/decisioni/0009-rilascio-continuo-con-approvazione.md)).

| Workflow | Quando | Cosa fa |
|----------|--------|---------|
| `ci-api.yml` | PR e `main` (API) | build e test dell'API, scansione vulnerabilità dipendenze, elenco licenze |
| `ci-web.yml` | PR e `main` (web) | build, test, immagine web (amd64 e arm64), `npm audit`, scansione vulnerabilità immagine, elenco licenze |
| `ci-desktop.yml` | PR (web, desktop); richiamato da Pubblica desktop | installer Windows (artifact `civil-beefy-desktop-windows`, non ancora firmato) |
| `android.yml` | PR (web, desktop); richiamato da Pubblica APK | APK Android firmato (artifact `civil-beefy-android-apk`) |
| `pubblica-desktop.yml` | dopo un Deploy riuscito, o a mano | installer Windows per il commit installato nel bucket S3 dei rilasci (`releases/windows/`) |
| `pubblica-apk.yml` | dopo un Deploy riuscito, o a mano | APK Android per il commit installato nel bucket S3 dei rilasci (`releases/android/`) |
| `ci-workflows.yml` | PR (workflow, script, hook) | actionlint e shellcheck |
| `release-images.yml` | ogni push su `main` | immagini su GHCR (`sha-<commit>`, `latest`), approvazione con `/deploy` su un'issue, poi deploy |
| `deploy.yml` | dal rilascio dopo `/deploy`, o a mano | controlla la macchina, installa un commit via SSH, verifica `/api/health`; a mano anche per tornare a un commit precedente |
| `prepare-server.yml` | a mano | prepara o rimette in ordine il server: aggiornamenti, firewall, SSH, Docker, `.env`, backup |

Scelte: [ADR 0009](docs/decisioni/0009-rilascio-continuo-con-approvazione.md).

**Produzione su un VPS** (es. Aruba, OVH; da circa 5–11 € al mese): guida passo passo in
[docs/deploy-vps.md](docs/deploy-vps.md): pochi passi a mano (VPS, utente, dominio, environment
GitHub), poi **Prepara server**; a ogni rilascio approvi l'installazione commentando `/deploy`.

**Produzione su un server cloud**: guida passo passo in
[docs/deploy-cloud.md](docs/deploy-cloud.md); file in `infra/deploy/cloud/`
(Caddy con HTTPS automatico, PostgreSQL, Keycloak, API, web). Scelte: [ADR 0002](docs/decisioni/0002-deploy-target.md).
