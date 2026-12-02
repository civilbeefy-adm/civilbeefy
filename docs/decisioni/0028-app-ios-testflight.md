# ADR 0028 — App iOS con Tauri, distribuita con TestFlight

- Stato: accettata (30/11/2026). Completa [ADR 0011](0011-app-android.md); sostituisce «iOS non è previsto» di `docs/architettura.md`.

## Contesto

Servono iPhone e iPad accanto a Windows e Android, senza una seconda base di codice. La PWA funziona già su iOS (Safari → Aggiungi alla schermata Home), ma non è un'app installabile da TestFlight/App Store. Tauri 2, già in casa, supporta iOS.

## Decisione

1. **Stesso progetto Tauri** (`apps/desktop/src-tauri`) e stessa build di `apps/web`: niente build Angular separata, niente ramo di codice per iOS. Sull'app iOS l'origine è `tauri://localhost`, già prevista da `isPackagedDesktopApp()`, da CORS e dal client Keycloak `civil-beefy-desktop`: nessuna modifica a frontend, API o realm.
2. **Progetto Xcode non versionato.** `tauri ios init` richiede macOS e non si può eseguire sulle macchine Linux di sviluppo, quindi `gen/apple` si rigenera a ogni build nel runner (`/gen/apple` è in `.gitignore`). A differenza di `gen/android`, non contiene la firma, che arriva solo dai secret. Le impostazioni che ci servono stanno in file versionati: `Info.ios.plist` (unito da Tauri all'Info.plist generato) e il workflow.
3. **Distribuzione solo con TestFlight** (poi, volendo, App Store): l'IPA non si può scaricare e installare da un link come l'APK, quindi **non passa dallo storage S3** ([ADR 0024](0024-apk-su-storage-s3.md)) e la pagina `/app-desktop` non cambia. Chi vuole l'app riceve un invito o un link pubblico di TestFlight.
4. **Workflow `ios.yml` «iOS TestFlight»**: solo avvio a mano, runner `macos-latest` (costo circa dieci volte Linux), non legato al deploy. Compila l'IPA (`--export-method app-store-connect`), con numero di build = numero di esecuzione, e lo carica con `xcrun altool` e una chiave API di App Store Connect. Senza i sette secret `APPLE_*`/`IOS_MOBILE_PROVISION` si ferma subito con il nome di quello mancante.
5. **Crittografia**: `ITSAppUsesNonExemptEncryption=false` in `Info.ios.plist`. L'app usa solo TLS del sistema (esente), quindi non deve rispondere al questionario a ogni build. È una dichiarazione dell'editore: va riverificata se si aggiunge crittografia propria.

## Conseguenze

- Costo: Apple Developer Program, 99 $/anno. Chi installa da TestFlight non paga.
- Le build di TestFlight scadono dopo 90 giorni: servono rilasci periodici.
- **Mai provato su un Mac**: questa decisione è stata scritta da un ambiente Linux. La prima esecuzione del workflow può richiedere correzioni (icone, firma): è prevista, e la voce 0.9 della roadmap resta 🟨 finché non arriva una build su TestFlight installata su un iPhone.
- L'icona sorgente è 512 px con trasparenza; per l'App Store serve 1024 px senza trasparenza (il workflow la appiattisce su bianco, ma una sorgente a 1024 è meglio).
- I limiti dell'app impacchettata (login nella finestra dell'app, nessun aggiornamento automatico oltre a TestFlight) restano quelli di ADR 0011.

## Aggiunta: prova gratuita con Sideloadly

Per provare l'app senza account a pagamento il workflow manuale `ios-sideload.yml` costruisce un **IPA non firmato** (`CODE_SIGNING_ALLOWED=NO` scritto in ogni `buildSettings` del progetto generato, perché `XCODE_XCCONFIG_FILE` da solo non basta; `tauri ios build` produce un `.app` in DerivedData, che si impacchetta a mano in `Payload/`) e lo pubblica come artifact per 7 giorni, senza secret. La firma la fa Sideloadly con l'Apple ID gratuito di chi installa (app valida 7 giorni, max 3 app). È solo per prove, non per i clienti. Il progetto Xcode e la fase di compilazione sono stati verificati su un runner macOS reale (30/11/2026); la compilazione completa e l'installazione su iPhone no, al momento della scrittura.
