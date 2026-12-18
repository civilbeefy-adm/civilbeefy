# Guida per chi sviluppa

Build e test, configurazione dell'immagine web, aspetto grafico, notifiche, permessi e workflow di CI. Per far partire il progetto in locale
vedi [avvio-locale.md](avvio-locale.md); per il piano e il flusso di lavoro [README.md](README.md).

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
npm run lint              # ESLint (angular-eslint), bloccante in CI
npm run format:check      # Prettier: controllo; `npm run format` riformatta
# Budget del bundle: angular.json (iniziale 700 kB avviso, 900 kB errore)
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
vedi [apps/desktop/README.md](../apps/desktop/README.md#distribuire-lapp-agli-utenti-pagina-di-download).
Dettagli, prerequisiti e cose da fare prima della vendita (firma, aggiornamenti):
[apps/desktop/README.md](../apps/desktop/README.md).

## Aspetto grafico e marchio

Interfaccia con **Angular Material** (gratuita, MIT), pensata per il PC: barra superiore leggera (logo, cantiere
corrente, sincronizzazione, notifiche, profilo) e menu laterale; sul telefono anche una barra in basso con le
destinazioni di tutti i giorni. Scelta e alternative: [ADR 0006](decisioni/0006-interfaccia-angular-material.md).

- **Logo e colori del prodotto**: `apps/web/public/branding/logo.svg` e palette generata dal
  colore principale `#0B5C8E` e di accento `#F2B300`, il giallo del logo (procedura in [apps/web/README.md](../apps/web/README.md)). Il simbolo a celle
  esagonali è usato anche come icona della scheda del browser e dell'app desktop.
- **Marchio di un cliente** senza ricompilare: `branding` in `config.json` (nome, logo, colore
  principale e di accento) o, con Docker, `BRAND_NAME`, `BRAND_LOGO_URL`, `BRAND_PRIMARY_COLOR`,
  `BRAND_ACCENT_COLOR`. Vale anche per le **pagine di accesso** (Keycloak sullo stesso dominio legge lo
  stesso `config.json`): nessun segno di Keycloak, solo nome, logo e colori dell'installazione.
- Font (Inter) e icone (Material Symbols) sono inclusi nell'app: niente Google Fonts.

## Utenti, ruoli e permessi (riassunto)

- La pagina di login di Keycloak usa il tema `civil-beefy`, con logo, colore e font dell'applicazione
  (`infra/keycloak/themes/civil-beefy`; tema per un cliente: [infra/keycloak/README.md](../infra/keycloak/README.md)).
- Utenti e ruoli si gestiscono in Keycloak (realm `civil-beefy`); ogni utente ha l'attributo
  `tenant_id` (azienda). Guida per chi amministra (utenti, ruoli, nuove aziende e licenze):
  [docs/gestione-utenti-e-aziende.md](gestione-utenti-e-aziende.md); dettagli tecnici:
  [infra/keycloak/README.md](../infra/keycloak/README.md).
- I ruoli dell'azienda si gestiscono dall'app: pagina **Utenti → Permessi per ruolo** (`roles:manage`) e selettore
  multiplo dei ruoli nella pagina **Utenti** (un utente può averne più d'uno). Stanno nel database
  ([ADR 0035](decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md)); Keycloak non ha ruoli. L'azienda ha Amministratore di Sistema, Proprietà, Manager, Amministrativo, Capocantiere, Caposquadra, Operaio e Subappaltatore / Cottimista; nella pagina «Permessi per ruolo» ogni voce di menu ha una casella e la scelta Consultazione / Modifica, e un organigramma interattivo in cima mostra e modifica la gerarchia dei ruoli, con l'Amministratore di Sistema fuori dai livelli (`PUT /api/roles/hierarchy`, colonna `hierarchy_level`, V19; solo organizzativa, non cambia i permessi).
- Il ruolo di sistema `admin` ha tutto il catalogo; gli altri ruoli concedono i permessi scelti dall'azienda (modelli in `ModelliRuolo`). Permessi principali:

| Permesso | ruolo di sistema (`admin`) |
|----------|:-----:|
| `assistant:use` — usare l'assistente (se incluso nel piano) | ✓ |
| `notifications:send` — inviare comunicazioni ai dipendenti e vederne la presa visione | ✓ |
| `users:manage` — gestire gli utenti dell'azienda ([ADR 0027](decisioni/0027-gestione-utenti-da-parte-dell-azienda.md)) | ✓ |
| `attachments:read` — consultare gli allegati, se si può leggere anche l'entità a cui sono appesi | ✓ |
| `attachments:write` — aggiungere e rimuovere allegati, se si può scrivere anche l'entità a cui sono appesi | ✓ |
| `<voce>:view` / `<voce>:edit` — **ogni voce di menu e sottomenu** (es. `cantieri-elenco`, `maestranze-ore`): la vede / la può anche modificare; elenco in `VociMenu.java`. Il ruolo di sistema le ha tutte | ✓ |
| `roles:manage` — gestire ruoli e assegnazioni dell'azienda (`/api/roles`, [ADR 0035](decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md); per impostazione solo il ruolo di sistema; distinta da `users:manage`) | ✓ |

Ogni entità di dominio aggiunge i propri permessi `<entità>:read` e `<entità>:write` con un `ContributoCatalogo` (vedi il
ricettario in [CLAUDE.md](../CLAUDE.md)) e li concede ai modelli di ruolo giusti in `ModelliRuolo`.

## Notifiche e comunicazioni

Dettagli: [ADR 0005](decisioni/0005-notifiche.md).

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

1. Avvia lo stack locale ([docs/avvio-locale.md](avvio-locale.md)): Mailpit è già compreso.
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
  dall'API ([ADR 0024](decisioni/0024-apk-su-storage-s3.md)).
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
la richiesta scade e si può sempre lanciare **Deploy** a mano ([ADR 0009](decisioni/0009-rilascio-continuo-con-approvazione.md)).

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

Scelte: [ADR 0009](decisioni/0009-rilascio-continuo-con-approvazione.md).

**Produzione su un VPS** (es. Aruba, OVH; da circa 5–11 € al mese): guida passo passo in
[docs/deploy-cloud.md](deploy-cloud.md): pochi passi a mano (VPS, utente, dominio, environment
GitHub), poi **Prepara server**; a ogni rilascio approvi l'installazione commentando `/deploy`.

**Produzione su un server cloud**: guida passo passo in
[docs/deploy-cloud.md](deploy-cloud.md); file in `infra/deploy/cloud/`
(Caddy con HTTPS automatico, PostgreSQL, Keycloak, API, web). Scelte: [ADR 0002](decisioni/0002-deploy-target.md).
