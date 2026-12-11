---
paths:
  - "apps/web/src/**"
---

# Frontend (Angular)

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

## Ricettario: nuova entità

5. **Frontend**: crea service e page in `features/<entità>/`, rotta in `app.routes.ts` con
   `permissionGuard` ed eventuale `featureGuard`.
6. **Offline**: tabella in `db/db-locale.ts` con una **nuova** `version()` (mai modificare quelle
   esistenti), e aggiungila a `DatiLocaliService.clear()` (regola di privacy, ADR 0008).
7. **Scritture dal client**: solo `SincronizzazioneService.enqueue()`, mai chiamate dirette alle API di
   scrittura (eccezione: la console di piattaforma, `ConsoleApiService`). La cancellazione toglie il
   record dalla copia locale e accoda `delete`; il caricamento successivo chiede a
   `SincronizzazioneService.pendingByEntity()` cosa è ancora in coda, per non rimettere in locale un record già
   cancellato né buttarne uno non ancora creato (il service di ogni entità fa lo stesso nel suo `load()`).

## Regole

- Il codice web resta unico per browser e desktop: le differenze passano da `isPackagedDesktopApp()` e dalla configurazione, mai da build separate. Firma del codice e chiavi degli aggiornamenti stanno solo nei GitHub Secrets.
- Interfaccia: solo componenti Angular Material. Colori, forme e tipografia solo dalle variabili di sistema (`var(--mat-sys-…)`), mai colori fissi. L'accento giallo (`--mat-sys-tertiary`, con testo `--mat-sys-on-tertiary`) si usa solo come riempimento, mai come colore del testo: il marchio del cliente (`branding` in config.json) deve applicarsi ovunque. Font e icone restano inclusi nell'app (niente Google Fonts o CDN esterni).
- **Frontend: usa sempre le skill di progetto** (`.claude/skills`). Ogni pagina, componente o restyling del frontend
  parte da `impeccable` e `frontend-design` (direzione visiva, gerarchia, tipografia, spazi, stati vuoti e di
  caricamento, micro-interazioni), con `ui-ux-pro-max` per pattern, accessibilità e interazione; a lavoro finito
  `web-design-guidelines` ne verifica la conformità. L'obiettivo è un'app **professionale, moderna e accattivante**:
  mai il layout minimo «tabella + form». Si invocano **prima** di scrivere il codice e si controlla il risultato con
  l'app in esecuzione (screenshot su PC e telefono, tema chiaro e scuro) prima di chiudere la PR. Le skill lavorano
  dentro i vincoli di questo file: solo Angular Material e variabili `--mat-sys-*` (niente colori fissi né librerie
  UI nuove), font e icone inclusi, marchio del cliente applicato ovunque, stati sempre con testo oltre al colore.
  Una PR che tocca il frontend dichiara nella descrizione quali skill ha usato.
- Date: ogni campo data usa il selettore di Angular Material (`app-campo-data`, `shared/campo-data.component.ts`), mai `<input type="date">` nativo. Le librerie esterne (es. il Gantt) si configurano in italiano.
- Ogni nuova libreria UI o di componenti va verificata sulla licenza prima di adottarla: il prodotto viene rivenduto (es. PrimeNG è commerciale oltre certe soglie, vedi ADR 0006).
- Privacy: solo cookie e archiviazioni tecniche (niente statistiche, font o contenuti esterni senza un banner di consenso deciso prima). Ogni nuovo cookie o archivio nel browser va nella pagina `/privacy` e in `docs/privacy-gdpr.md`. I dati offline appartengono a un solo utente (`DatiLocaliService`) e si cancellano all'uscita (`LogoutService`): una nuova tabella Dexie va inclusa in `DatiLocaliService.clear()`.
- Le scritture offline passano dalla tabella outbox. Non chiamare direttamente le API di scrittura dai componenti. Eccezione: la console di piattaforma, solo online (`ConsoleApiService`).
- Gli ID delle entità sono UUID generati dal client (preferibilmente v7).

Controllo meccanico prima di chiudere: `.github/scripts/controlla-regole.sh` (colori fissi, `type="date"`, `version()` Dexie, archivi nel browser).
- Console di piattaforma (`/console`, `/api/platform/**`, ADR 0010): solo per gli amministratori della piattaforma (realm `piattaforma`, ruolo `platform-admin`, OTP obbligatoria). Mai dati di dominio delle aziende nella console; nessun token dei dipendenti verso `/api/platform`.
