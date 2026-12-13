# App impacchettata (Tauri 2) — Windows, Android e iOS

L'app **incapsula la build web** di `apps/web`: nessun codice duplicato.
Tauri fornisce la finestra nativa e i pacchetti: su Windows **MSI** e setup **.exe** (NSIS,
WebView2), su Android un **APK** firmato (WebView di sistema).
Scelte e motivazioni: [ADR 0004](../../docs/decisioni/0004-app-desktop.md) (desktop) e
[ADR 0011](../../docs/decisioni/0011-app-android.md) (Android).

- [Distribuire l'app agli utenti (pagina di download)](#distribuire-lapp-agli-utenti-pagina-di-download)
- [Scaricare l'MSI già pronto dalla CI](#scaricare-lmsi-dalla-ci-senza-installare-nulla)
- [Creare l'MSI sul proprio PC](#creare-lmsi-sul-proprio-pc)
- [Installare e provare l'app](#installare-e-provare-lapp)
- [APK Android](#apk-android)
- [Problemi frequenti](#problemi-frequenti)
- [Da fare prima della vendita](#da-fare-prima-della-vendita)

## Come funziona

- **Un solo installer per tutti i clienti.** Al primo avvio l'app chiede l'**indirizzo del server**
  dell'azienda (es. `https://civilbeefy.azienda.it`), scarica da lì `config.json` e conserva
  l'ultima copia per avviarsi anche offline. Il server si cambia da *Profilo → Cambia server*.
- **Login**: stesso Keycloak della web, client pubblico `civil-beefy-desktop`. La pagina di login
  si apre nella finestra dell'app e al termine torna nell'app.
- **API**: l'app gira sull'origine `http://tauri.localhost`; l'API la accetta (CORS).
- La modalità «app impacchettata» si riconosce da sola (`apps/web/src/app/core/platform.ts`):
  la stessa build web vale per browser, desktop e Android. Su Android valgono quindi le stesse
  regole del desktop: scelta del server al primo avvio, client `civil-beefy-desktop`, niente
  service worker.

```
apps/desktop/
├── package.json                 # CLI di Tauri: npm run dev / npm run build
└── src-tauri/
    ├── tauri.conf.json          # finestra, installer (lingua italiana), comandi di build della web
    ├── tauri.android.conf.json  # solo Android: finestra a tutto schermo (unito al file sopra)
    ├── Cargo.toml, Cargo.lock
    ├── capabilities/            # permessi delle API native (per ora solo core:default)
    ├── icons/                   # generate da apps/web/public/icons/icon-512x512.png
    ├── gen/android/             # progetto Android generato da Tauri (versionato: contiene la firma)
    └── src/                     # main.rs (solo desktop), lib.rs (comune, con mobile_entry_point)
```

## Distribuire l'app agli utenti (pagina di download)

Gli utenti scaricano l'app dal **server della loro azienda**, alla pagina pubblica
**`https://<dominio>/app-desktop`** («App per Windows e Android»), collegata dalla pagina di accesso
e dal menu utente (nascosta dentro l'app già installata). La pagina mostra:

- l'**indirizzo del server** da inserire al primo avvio, con il pulsante *Copia*: è lo stesso per
  entrambe le piattaforme;
- **Windows**: il setup `.exe` (installazione per l'utente, senza permessi di amministratore), i
  passi di installazione compreso l'avviso di SmartScreen finché l'app non è firmata, e per il
  reparto IT il pacchetto **MSI** (installazione centralizzata);
- **Android**: l'**APK** firmato, con il passaggio del consenso a installare «da questa origine»
  (l'app non passa dal Play Store);
- gli SHA-256 di tutti i file.

Come ci arrivano i pacchetti:

1. alla fine di un **Deploy** riuscito (quindi approvato) il job `pubblica-app` avvia **Pubblica
   desktop**, che costruisce gli installer (**CI Desktop**, Windows), e **Pubblica APK**, che
   costruisce l'APK (**CI Android**, Linux), per il commit appena installato: due esecuzioni separate,
   che non rendono rosso il deploy se falliscono;
2. `.github/scripts/pubblica-rilascio-s3.sh` li carica nel bucket `releases` con nomi fissi
   (`civilbeefy-setup.exe`, `civilbeefy.msi`, `civilbeefy.apk`) in
   `releases/<windows|android>/<commit>/`, e poi scrive `releases/<piattaforma>/latest.json`
   (versione, commit, data, dimensioni, SHA-256);
3. la pagina chiede all'API `GET /api/releases/windows` e `GET /api/releases/android` i dati e, al
   clic su «Scarica», un URL firmato di 10 minuti ([ADR 0024](../../docs/decisioni/0024-apk-su-storage-s3.md)).

I pacchetti non sono nell'immagine web: un APK o un installer nuovo si pubblica senza ricostruire le
immagini, e viceversa. Se manca una piattaforma la pagina offre l'altra; senza nessuna dice che il
download non è disponibile. Per pubblicare la prima volta, o riprovare dopo un errore, avvia i
workflow a mano da Actions → **Run workflow** (commit vuoto = l'ultimo del ramo scelto). Poiché
l'app si costruisce dal commit installato, un ritorno indietro del server riporta anche l'app a quella
versione (la cache per contenuto evita di ricompilare).

Configurazione, nell'environment `production` di GitHub:

| Tipo | Nome | Note |
|------|------|------|
| secret | `S3_RELEASES_BUCKET` | nome del bucket dei rilasci |
| secret | `S3_RELEASES_ACCESS_KEY`, `S3_RELEASES_SECRET_KEY` | chiave **solo di quel bucket**, Object Read & Write |
| variabili | `S3_ENDPOINT`, `S3_REGION` | le stesse degli allegati |

Il server riceve `S3_RELEASES_BUCKET` dal workflow **Prepara server** e legge il bucket con le
chiavi `S3_*` già in uso: il loro token deve includere anche il bucket `releases`. Per ripristinare
una versione precedente basta riscrivere `latest.json` con i dati di una vecchia cartella
`<commit>/`. Le cartelle dei commit si accumulano: imposta in Cloudflare R2 una regola di ciclo di
vita sul bucket (eliminare gli oggetti con prefisso `releases/` dopo, per esempio, 90 giorni).
In locale la pagina funziona solo con un bucket raggiungibile: senza `S3_RELEASES_BUCKET`
l'API risponde 404 e la pagina dice che l'app non è disponibile.

## Scaricare l'MSI dalla CI (senza installare nulla)

Le pull request che toccano `apps/web` o `apps/desktop` fanno partire **CI Desktop**, che crea gli
installer su Windows; su `main` li crea **Pubblica desktop**.

1. GitHub → repository → **Actions** → **Pubblica desktop** (per `main`) o **CI Desktop** (per una PR) → l'esecuzione che interessa.
2. In fondo alla pagina, sezione **Artifacts**: scarica `civil-beefy-desktop-windows` (zip).
3. Dentro ci sono `Civil Beefy_<versione>_x64_it-IT.msi` e `Civil Beefy_<versione>_x64-setup.exe`.

Con GitHub CLI:

```bash
gh run download --repo civilbeefy-adm/civilbeefy --name civil-beefy-desktop-windows
```

## Creare l'MSI sul proprio PC

### 1. Prerequisiti (una volta sola)

| Cosa | Come (PowerShell) |
|------|-------------------|
| Microsoft C++ Build Tools, carico «Sviluppo di applicazioni desktop con C++» | `winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"` |
| Rust (toolchain MSVC) | `winget install Rustlang.Rustup`, poi riaprire il terminale e `rustup default stable-msvc` |
| Node.js 22 | `winget install OpenJS.NodeJS.LTS` (o la versione 22 dal sito) |
| WebView2 | già presente su Windows 10 e 11 |
| VBScript (serve a WiX per creare l'MSI) | Impostazioni → Sistema → Funzionalità facoltative → *VBSCRIPT* deve essere installata |

Controllo rapido:

```bash
rustc --version
cargo --version
node --version
```

WiX (per l'MSI) e NSIS (per il setup .exe) **non** vanno installati: Tauri li scarica da solo
alla prima build (serve la connessione a Internet).

### 2. Dipendenze del progetto

Dalla radice del repository, prima la web app (la build desktop la compila) e poi la desktop:

```bash
cd apps/web
npm ci
cd ../desktop
npm ci
```

### 3. Build dell'MSI

Da `apps/desktop`:

```bash
npm run build -- --bundles msi
```

Senza `--bundles msi` vengono creati sia l'MSI sia il setup `.exe`.
La prima build richiede 10–15 minuti (compilazione Rust); le successive sono molto più veloci.

Risultato:

```
apps/desktop/src-tauri/target/release/bundle/msi/Civil Beefy_0.1.0_x64_it-IT.msi
```

La versione nel nome del file è `version` in `src-tauri/tauri.conf.json`: aumentala a ogni
rilascio, altrimenti Windows non aggiorna un'installazione esistente.

## Installare e provare l'app

1. Doppio clic sull'MSI. L'installer **non è ancora firmato**: Windows SmartScreen mostra
   «Windows ha protetto il PC» → *Ulteriori informazioni* → *Esegui comunque*.
2. Avvia **Civil Beefy** dal menu Start: compare *Collegati alla tua azienda*.
3. Inserisci l'indirizzo del server e accedi.

### Con lo stack locale (sviluppo)

Servono database, Keycloak, API e web avviati come nel README principale, con due attenzioni:

- **Keycloak deve conoscere il client `civil-beefy-desktop`.** Se il container di Keycloak è stato
  creato prima dell'app desktop, ricrealo (l'import del realm avviene solo alla creazione):
  da `infra/docker`, `podman-compose up -d --force-recreate keycloak`.
- Come indirizzo del server inserisci `http://localhost:4200` (con `npm start` in apps/web).

Se dopo l'indirizzo l'app segnala «Server non raggiungibile» anche con il server acceso,
WebView2 sta bloccando le richieste verso `localhost` da un'app (protezione *Local Network
Access* delle versioni recenti). Con un server reale (`https://…`) non succede; per lo sviluppo
usa la modalità sviluppo qui sotto.

### Modalità sviluppo (senza installer)

```bash
npm run dev
```

Avvia anche `ng serve` di apps/web e apre la finestra su `http://localhost:4200` con ricarica
automatica. In questa modalità l'app si comporta come la web: niente scelta del server, client
`civil-beefy-web`, proxy `/api`.

## APK Android

L'APK contiene la stessa build di `apps/web`. Il progetto Android generato da Tauri sta in
`src-tauri/gen/android/`: è **versionato** perché contiene la configurazione di firma, quindi
non va rigenerato con `tauri android init` senza rimettere quelle modifiche.

### Scaricare l'APK dalla CI

Il workflow **CI Android** (`.github/workflows/android.yml`) gira sulle pull request che toccano
`apps/web` o `apps/desktop` e a mano (*Actions → CI Android → Run workflow*); su `main` lo richiama
**Pubblica APK**. Pubblica l'artifact `civil-beefy-android-apk`.

Sulle pull request, se i secret di firma non ci sono, il workflow costruisce l'APK di **debug** per
verificare che il contenitore compili e non lo pubblica: l'artifact `civil-beefy-android-apk` esiste
solo per le build di rilascio firmate (su `main`, a mano, richiamate da Pubblica APK), che senza
secret falliscono.

```bash
gh run download --repo civilbeefy-adm/civilbeefy --name civil-beefy-android-apk
```

Gli utenti però non passano da qui: scaricano l'APK dalla pagina `/app-desktop` del loro server
(sezione «Distribuire l'app agli utenti»); l'APK arriva dal bucket S3 dei rilasci.

### Chiave di firma (una volta sola)

Android installa solo APK firmati, e **la chiave non si può cambiare**: un APK firmato con
un'altra chiave è un'app diversa e non aggiorna quella installata. La chiave va conservata
(gestore di password o cassaforte aziendale), **fuori dal repository**.

`keytool` arriva con qualsiasi JDK (anche quello di Android Studio). Da una cartella **fuori dal
repository**:

```bash
keytool -genkeypair -v -keystore release.keystore -alias app-release -keyalg RSA -keysize 2048 -validity 10000
```

Chiede una password e i dati del certificato (nome, organizzazione, paese: valgono solo come
etichetta, non li verifica nessuno).

> **Una sola password.** Il formato predefinito dei JDK recenti è PKCS12, che non ammette una
> password diversa per la chiave: `keytool` avvisa «Different store and key passwords not supported
> for PKCS12 KeyStores» e ignora `-keypass`. Quindi `ANDROID_KEY_PASSWORD` e
> `ANDROID_KEYSTORE_PASSWORD` vanno impostati con **lo stesso valore**, altrimenti la build fallisce
> con un errore poco chiaro sulla lettura della chiave.

Poi si caricano i quattro valori nei **GitHub Secrets** del repository
(*Settings → Secrets and variables → Actions → New repository secret*), mai nel codice:

| Secret | Valore |
|--------|--------|
| `ANDROID_KEYSTORE_BASE64` | la keystore codificata in base64 (comandi qui sotto) |
| `ANDROID_KEYSTORE_PASSWORD` | la password scelta sopra |
| `ANDROID_KEY_ALIAS` | alias della chiave: `app-release` |
| `ANDROID_KEY_PASSWORD` | di nuovo la stessa password |

La codifica deve essere **su una riga sola**, senza a capo:

```bash
base64 -w0 release.keystore > release.keystore.b64   # Linux
```

```bash
base64 -i release.keystore -o release.keystore.b64   # macOS
```

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore")) | Set-Clipboard   # Windows
```

Si incollano dall'interfaccia di GitHub, oppure con `gh secret set ANDROID_KEYSTORE_BASE64 < release.keystore.b64`
e `gh secret set ANDROID_KEYSTORE_PASSWORD` (per le password il valore si digita quando richiesto,
non si scrive nel comando: finirebbe nella cronologia della shell). Dopo l'invio, cancella il file
`.b64`: è la chiave in chiaro.

Finché i secret mancano, **CI Android** si ferma con «Manca il secret ANDROID_KEYSTORE_BASE64»: è
voluto, un APK non firmato non si installa.

### Compilare l'APK sul proprio PC

Serve l'SDK Android (Android Studio o i *command line tools*) con un NDK, e i target Rust:

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

Variabili d'ambiente richieste da Tauri: `ANDROID_HOME` (cartella dell'SDK), `NDK_HOME`
(cartella della versione di NDK, es. `$ANDROID_HOME/ndk/27.2.12479018`) e un JDK 21.

Per la build di rilascio serve `src-tauri/gen/android/key.properties`, che **non sta nel
repository** (lo esclude `.gitignore`):

```properties
storeFile=/percorso/assoluto/release.keystore
storePassword=…
keyAlias=app-release
keyPassword=…
```

`storeFile` è assoluto oppure relativo a `src-tauri/gen/android/`. Senza questo file la build di
rilascio si ferma con un errore: è voluto, un APK non firmato non si installa.

Da `apps/desktop`:

```bash
npm run tauri -- android build --apk
```

Risultato: `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
(le quattro architetture; richiede tutti i target di `rustup target add` qui sopra).

La CI (`android.yml`) compila solo **arm64-v8a** (`--target aarch64`), cioè quasi tutti i telefoni
in uso: l'APK risultante sta in `.../apk/arm64/release/app-arm64-release.apk` e non parte sui
telefoni a 32 bit né sugli emulatori x86. Per includerli aggiungi il target a `android.yml` e usa
`--target aarch64 armv7` (il tempo di compilazione cresce in proporzione).

### Provare l'app durante lo sviluppo

Con un emulatore acceso o un telefono collegato in debug USB, sempre da `apps/desktop`:

```bash
npm run tauri -- android dev
```

Come `npm run dev` sul desktop, carica `http://localhost:4200` con ricarica automatica: l'app si
comporta come la web (client `civil-beefy-web`, proxy `/api`). Le build di debug usano la chiave di
debug di Android, quindi `key.properties` non serve.

## App iOS

Stesso progetto e stessa build web, distribuita **solo con TestFlight** ([ADR 0028](../../docs/decisioni/0028-app-ios-testflight.md)):
l'IPA non si scarica da `/app-desktop`. Il progetto Xcode non è versionato, lo genera il workflow.
Non si compila su Linux né su Windows: serve macOS con Xcode, oppure il workflow.

### Una volta sola (account Apple)

1. Iscriviti all'**Apple Developer Program** (99 $/anno) su developer.apple.com.
2. In *Certificates, Identifiers & Profiles*: crea l'**App ID** `it.civilbeefy.desktop`, un certificato
   **Apple Distribution** (esportalo come `.p12` con password dal Portachiavi) e un profilo
   **App Store** per quell'App ID e quel certificato.
3. In *App Store Connect → App* crea l'app «Civil Beefy» con lo stesso Bundle ID.
4. In *App Store Connect → Utenti e accesso → Chiavi* crea una **chiave API** (ruolo *Developer* o *App Manager*):
   annota Key ID e Issuer ID e scarica il file `.p8` (si scarica una volta sola).
5. Imposta i secret del repository (i valori in base64 con `base64 -i file | pbcopy`; mai nel codice):

```bash
gh secret set APPLE_CERTIFICATE < <(base64 -i certificato.p12)
gh secret set APPLE_CERTIFICATE_PASSWORD
gh secret set IOS_MOBILE_PROVISION < <(base64 -i profilo.mobileprovision)
gh secret set APPLE_DEVELOPMENT_TEAM      # Team ID, 10 caratteri
gh secret set APPLE_API_KEY               # Key ID
gh secret set APPLE_API_ISSUER            # Issuer ID
gh secret set APPLE_API_KEY_BASE64 < <(base64 -i AuthKey_XXXXXXXXXX.p8)
```

### Provare l'app gratis con Sideloadly (senza account a pagamento)

Per provare l'app sul **proprio** iPhone con un Apple ID gratuito: la build la fa GitHub, la firma
e l'installazione le fa Sideloadly dal computer. Limiti di Apple: l'app **scade dopo 7 giorni**
(si reinstalla), al massimo 3 app per Apple ID, solo per il tuo telefono. Non è una distribuzione.

1. *Actions → iOS IPA non firmato → Run workflow*. A fine esecuzione scarica l'artifact
   `civilbeefy-ios-senza-firma` (zip con dentro `civilbeefy-ios-senza-firma.ipa`) e scompattalo.
2. Sul computer (Windows o Mac) installa **iTunes** e **iCloud** dal sito di Apple (su Windows non quelli
   del Microsoft Store) e **Sideloadly** da sideloadly.io.
3. Collega l'iPhone con il cavo, sbloccalo e tocca *Autorizza* se te lo chiede.
4. In Sideloadly scegli l'iPhone, trascina l'IPA, inserisci il tuo Apple ID e premi *Start*.
5. Sull'iPhone: *Impostazioni → Generali → VPN e gestione dispositivo* → tocca il tuo Apple ID → *Autorizza*.
   Su iOS 16 o successivi serve anche *Impostazioni → Privacy e sicurezza → Modalità sviluppatore* → attiva e riavvia.
6. Apri l'app: al primo avvio chiede l'indirizzo del server.

Dopo 7 giorni l'app smette di aprirsi: ripeti il punto 4 (i dati dell'app si mantengono se reinstalli sopra).
Consiglio: un Apple ID dedicato alle prove, perché Sideloadly vi invia le credenziali ad Apple.

### Costruire e caricare

*Actions → iOS TestFlight → Run workflow*. Dopo qualche minuto (più il tempo di elaborazione di Apple)
la build compare in *App Store Connect → TestFlight*. Il numero di build è il numero dell'esecuzione.

### Installare sull'iPhone

1. Dall'App Store installa **TestFlight** (gratis).
2. In App Store Connect → TestFlight aggiungi un tester (con la sua email Apple) o crea un link pubblico.
3. Dall'iPhone apri l'invito o il link, tocca *Accetta* e poi *Installa*. Al primo avvio l'app chiede
   l'indirizzo del server, come su Windows e Android.

Le build di TestFlight scadono dopo 90 giorni.

| Problema | Causa |
|----------|-------|
| Il workflow si ferma subito con «Manca il secret …» | Secret non impostato (elenco sopra). |
| `altool`: errore di autenticazione | Ruolo della chiave API insufficiente, o Key ID/Issuer ID sbagliati. |
| App Store Connect rifiuta l'IPA per l'icona | L'icona ha trasparenza o non è 1024×1024: sostituisci `src-tauri/icons/icon.png`. |
| Build «Missing Compliance» in TestFlight | Manca `ITSAppUsesNonExemptEncryption` in `Info.ios.plist` (c'è: verifica che sia stato unito). |

## Problemi frequenti

| Messaggio | Soluzione |
|-----------|-----------|
| `linker 'link.exe' not found` | Mancano i C++ Build Tools (carico «Sviluppo di applicazioni desktop con C++»), oppure il terminale va riaperto dopo l'installazione. |
| `failed to run ...light.exe` / errore WiX | Attiva la funzionalità facoltativa **VBSCRIPT** di Windows e riprova. |
| `npm --prefix ../web run build` fallisce con `ng: not found` | Manca `npm ci` in `apps/web` (passo 2). |
| Android, dopo il login: `net::ERR_CLEARTEXT_NOT_PERMITTED` su `http://tauri.localhost/auth/callback` | Il redirect del login punta all'origine interna dell'app (http) e la build di rilascio vieta il traffico in chiaro. La deroga solo per `tauri.localhost` sta in `gen/android/app/src/main/res/xml/network_security_config.xml` (la build di debug permette http ovunque, in `src/debug`): serve un APK costruito con quel file. |
| Download di WiX o NSIS non riuscito | Serve Internet alla prima build; dietro proxy aziendale imposta `HTTPS_PROXY`. |
| L'MSI non sostituisce la versione installata | Aumenta `version` in `src-tauri/tauri.conf.json` prima della build. |
| Dopo il login Keycloak mostra «Invalid parameter: redirect_uri» | Il realm non contiene il client `civil-beefy-desktop`: ricrea il container di Keycloak. |
| Android: `Android SDK not found` o `NDK not found` | Mancano `ANDROID_HOME` o `NDK_HOME`. `NDK_HOME` indica la cartella di **una versione** del NDK, non `$ANDROID_HOME/ndk`. |
| Android: `Firma Android non configurata: manca …/key.properties` | Build di rilascio senza chiave: crea `key.properties` (sezione «APK Android») o usa `android dev` per provare. |
| Android: l'APK si compila ma non si installa («app non installata») | Un APK firmato con una chiave diversa non aggiorna quello già sul telefono: disinstalla prima la versione precedente. |

## Da fare prima della vendita

Tracciati come issue su GitHub.

- **Firma del codice** ([#3](https://github.com/civilbeefy-adm/civilbeefy/issues/3)). Senza firma,
  SmartScreen mostra «autore sconosciuto» e molte aziende bloccano l'installazione. Serve un
  certificato di firma del codice (OV/EV, oppure Azure Trusted Signing), configurato in
  `bundle.windows` di `tauri.conf.json` e in CI con il certificato nei GitHub Secrets.
- **Aggiornamenti automatici** ([#4](https://github.com/civilbeefy-adm/civilbeefy/issues/4)). Plugin
  `tauri-plugin-updater`, aggiornamenti firmati: la chiave privata solo nei GitHub Secrets
  (`TAURI_SIGNING_PRIVATE_KEY`), nell'app solo la chiave pubblica.
- **Versione**: allineare `version` di `tauri.conf.json` ai rilasci (tag Git).
- **Login nel browser di sistema** (pratica raccomandata per le app native, RFC 8252): da valutare.
- **Distribuzione aziendale**: l'MSI si presta all'installazione silenziosa
  (`msiexec /i "Civil Beefy_x.y.z_x64_it-IT.msi" /qn`) via Intune o criteri di gruppo; in futuro si
  potrà precompilare l'indirizzo del server con una proprietà dell'MSI.
- **macOS e Linux**: rimandati. **iOS**: richiede un Mac e un account sviluppatore Apple.
- **Aggiornamenti dell'app Android** ([#32](https://github.com/civilbeefy-adm/civilbeefy/issues/32)).
  L'APK sta fuori dal Play Store, quindi oggi l'utente lo riscarica a mano dalla pagina del server.
  Nella stessa issue il `versionCode`, che segue `version` di `tauri.conf.json`: va aumentato a ogni
  rilascio, altrimenti Android non vede un aggiornamento. `tauri-plugin-updater` (issue
  [#4](https://github.com/civilbeefy-adm/civilbeefy/issues/4)) non copre Android: serve un altro
  meccanismo.
- **Android, login nel browser di sistema**: Custom Tab invece della WebView dell'app (RFC 8252),
  come il punto già aperto per il desktop.
