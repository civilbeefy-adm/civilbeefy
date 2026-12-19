# Architettura di Civil Beefy

## Obiettivo

Civil Beefy è un'applicazione aziendale multi-tenant per le imprese edili. Ha una **base** (tenant,
identità, piattaforma, sincronizzazione, notifiche, allegati, assistente) e i **moduli di dominio**
costruiti sopra (cantieri, Gantt, maestranze, rapportini, materiali, attrezzature, contabilità, Dashboard):
stato di ciascuno in [roadmap.md](roadmap.md). Le nuove entità si aggiungono col ricettario di
[CLAUDE.md](../CLAUDE.md).

### In una pagina

| Domanda | Risposta in breve | Dettaglio |
|---------|-------------------|-----------|
| Cosa gira? | Client Angular (web, desktop e Android con Tauri) → API Spring Boot → PostgreSQL; identità in Keycloak | [Panoramica](#panoramica) |
| Come si separano le aziende? | `tenant_id` dal token, Row Level Security su ogni tabella, utente del database senza superuser | [Multi-tenant](#multi-tenant) |
| Chi può fare cosa? | Ruoli per azienda → permessi controllati nel backend; il piano (entitlement) decide le funzioni | [Identità e profilazione](#identità-e-profilazione), [Licenze ed entitlement](#licenze-ed-entitlement) |
| E senza rete? | Dati locali in Dexie e coda di scritture (outbox) inviata alla sincronizzazione | [Offline e sincronizzazione](#offline-e-sincronizzazione) |
| Come è organizzato il codice? | Monolite modulare, un pacchetto per modulo, dipendenze solo verso il basso | [Backend](#backend) |
| Chi gestisce il servizio? | La console di piattaforma, con realm Keycloak separato | [Console di piattaforma](#console-di-piattaforma) |
| Database e tabelle? | [database.md](database.md) |  |
| Come si installa e si aggiorna? | [deploy-cloud.md](deploy-cloud.md), [Installazione e rilasci](#installazione-e-rilasci) |  |

Le scelte e i loro motivi stanno negli ADR ([indice](decisioni/README.md)); questa pagina descrive il
risultato, non la storia.

Pensata per circa **50 utenti** per installazione, dove **ogni utente modifica principalmente la
propria parte** dei dati. Deve funzionare su web, mobile e desktop, anche **senza connessione** — una
funzionalità che richiede la rete è una funzionalità incompleta — e servire più aziende clienti da
un'unica istanza.

Il lavoro da fare, diviso in pull request: [roadmap.md](roadmap.md), con un file per modulo in [moduli/](moduli/).

## Panoramica

```
┌────────────── Client (stesso codice Angular) ──────────────┐
│  Web          Desktop (Tauri)      Android (Tauri)         │
│        IndexedDB (Dexie): dati locali + outbox             │
└───────────────┬───────────────────────────────┬────────────┘
                │ login OIDC (code + PKCE)      │ HTTPS + JWT
                ▼                               │ (tenant_id, roles, aud)
      ┌──────────────────┐                      ▼
      │  Keycloak        │  chiavi   ┌───────────────────────┐
      │  realm           │──────────▶│  API Spring Boot      │ auth · tenancy · licensing
      │  "civil-beefy"    │  (JWKS)   │                       │ ai · domini
      └──────────────────┘           └──────────┬────────────┘
                                                │ app.tenant_id per connessione
                                     ┌──────────▼────────────┐
                                     │  PostgreSQL + RLS     │ Flyway per le migrazioni
                                     └───────────────────────┘
```

## Client

- **Una sola web app Angular** in `apps/web`, con componenti **Angular Material** e layout per il PC
  (barra superiore e menu laterale; [ADR 0006](decisioni/0006-interfaccia-angular-material.md)).
- **Dashboard** (pagina iniziale, [ADR 0040](decisioni/0040-dashboard-a-blocchi-per-permessi.md), voce 1.8): registro
  tipizzato dei blocchi (`features/dashboard/blocchi.registro.ts`) in cui ogni blocco dichiara permesso, funzionalità
  di piano, dimensione e componente; la pagina mostra solo quelli consentiti. I blocchi dei moduli non ancora
  esistenti sono segnaposto in una sezione a parte. Un modulo nuovo aggiunge il proprio blocco qui, senza toccare la pagina.
  Dalla voce 1.8d i blocchi hanno i numeri veri: ognuno legge il suo endpoint `GET /api/dashboard/...` (pacchetto
  `cruscotto/`, [ADR 0048](decisioni/0048-numeri-della-dashboard.md)) con `CruscottoService`, che salva l'ultima risposta
  nella tabella Dexie `dashboard_views` e senza rete la mostra con «Senza rete: dati delle …». «Personalizza» (1.8b)
  sposta (trascinando con `@angular/cdk/drag-drop` o con i pulsanti), nasconde e allarga i blocchi; la disposizione sta
  in `dashboard_preferences` (Dexie) e va al server solo dalla outbox (`PUT`/`DELETE /api/dashboard/preferences/{id}`).
- **Cantieri** (voce 1.9, [modulo](moduli/cantieri.md)): `features/cantieri/` (elenco, scheda a tre sezioni, semaforo calcolato nel
  client da `semaforo.ts`), tabella Dexie `sites`, scritture dalla outbox verso `PUT /api/sites/{id}`; nel backend il pacchetto
  `cantieri/` pubblica `AmbitoCantieri` (ruoli «assegnati» vedono solo i cantieri di cui sono responsabili).
- **Gantt** (voce 1.10, [modulo](moduli/gantt.md)): `features/gantt/` con `@worktile/gantt` (MIT, tema sulle variabili `--mat-sys-*`),
  tabella Dexie `site_tasks`, scritture dalla outbox verso `PUT /api/site-tasks/{id}`; nel backend `AttivitaCantiere*` nel pacchetto
  `cantieri/`, con le attività filtrate dall'ambito dei cantieri. Pianificazione (1.10c): calendario lavorativo per cantiere
  (`site_calendars`, V13), ricalcolo delle successive e percorso critico come funzioni pure nel client. Controllo (1.10d): baseline (`site_baselines`, V14),
  vista WBS ed esportazione (PNG, PDF e stampa) generate nel browser.
- **Maestranze** (voce 1.12, [modulo](moduli/maestranze.md)): elenco personale (1.12a) in `features/maestranze/`
  (filtri come funzioni pure in `personale.filtri.ts`, scheda `persona-scheda.component.ts` nel pannello laterale, voce 4.6b), tabella Dexie `workers`, scritture
  dalla outbox verso `PUT /api/workers/{id}`; nel backend il pacchetto `maestranze/` verifica cantiere e caposquadra sulla
  stessa azienda con query proprie, senza dipendere dal pacchetto `cantieri/`. Ore del giorno (1.12b-d, ADR 0042):
  dalla 1.12r (ADR 0067) dentro `gestione-squadre.page.ts` con una riga per persona (`riga-ore.component.ts`) per
  capocantiere, caposquadra e operaio, e `ore-cantiere.page.ts` per «Subappalto e cottimo», tabelle Dexie `work_hours` e `work_hours_views`, scritture dalla
  outbox verso `PUT /api/work-hours/{id}` con il ruolo di chi scrive; foto della lavorazione come allegati
  `work_hours`, con il controllo di riga che il modulo registra in `PermessiEntitaDominio`.
  Costo della settimana (1.12h): `costo-settimana.page.ts` legge `GET /api/work-hours/costs` solo online (i costi non
  vanno in Dexie), con il permesso dell'elenco personale.
  Squadre (1.12q, ADR 0066): la squadra è il caposquadra con le persone assegnate a lui (`workers.team_leader_id`),
  senza tabelle né endpoint propri; «Gestione squadre» salva le schede persona dalla outbox; lo storico sta in
  `team_leader_history`, scritto da un trigger.
- **Rapportini** (voce 1.13a, [modulo](moduli/rapportini.md), ADR 0043): pagine `rapportino-giorno.page.ts`
  (telefono prima, poi PC) e `archivio-rapportini.page.ts` in `features/rapportini/`, tabelle Dexie `daily_reports`,
  `daily_report_works` e `daily_report_views`, scritture dalla outbox verso `PUT /api/daily-reports/{id}` (meteo, note,
  chiusura e riapertura con `status`) e `PUT`/`DELETE /api/daily-report-works/{id}`. Nel backend il pacchetto
  `rapportini/` calcola i presenti da `work_hours` con query proprie e li fotografa in `snapshot` alla chiusura.
  Racconti a voce (1.13b, ADR 0047): `racconti.dialog.ts` registra un WAV a 16 kHz (`registratore-wav.ts`) e lo
  invia come allegato `daily_report_dictations`; nel backend `RaccontoService` trascrive all'evento
  `AllegatoConfermato` e propone lo smistamento con il modulo `ia/`, e `RapportinoService` cancella l'audio alla
  chiusura. Lista da fare (1.13c): `lista-da-fare.page.ts` e `compito.dialog.ts`, compiti sopra la squadra in «Gestione squadre» (`compiti-del-giorno.component.ts`),
  tabelle Dexie `todo_tasks`, `todo_task_outcomes`, `todo_task_views`; `CompitoService` manda le notifiche.
- **Materiali e DDT** (voce 1.14a, [modulo](moduli/materiali-ddt.md), ADR 0044): pagine `carica-ddt.page.ts`
  (telefono di chi scarica: foto, cantiere, invio), `ddt.page.ts` (elenco unico con «Da controllare» e scheda nel
  pannello laterale, rotta `/materiali/ddt/:id`, voce 4.6c), `ddt-scheda.component.ts` (foto e righe con voce WBS,
  Duplica e quantità come operazioni; sola lettura per chi ha solo «Carica DDT»; usata dal pannello, da
  `ddt-nuovo.dialog.ts` per «DDT senza foto» e da `ddt-scheda.page.ts` per i DDT caricati da me) ed
  `elenco-materiali.page.ts` (elenco unico) in `features/materiali/`, tabelle Dexie `materials`, `delivery_notes` e
  `delivery_note_views`. Il DDT viaggia con tutte le righe in un'unica scrittura dalla outbox; le foto sono allegati
  `delivery_notes` che partono da soli. Nel backend il pacchetto `materiali/` scrive i movimenti di carico alla
  conferma e li sostituisce a ogni salvataggio di un DDT confermato. `LetturaDdtService` (1.14b) legge le foto con
  l'IA in background quando arriva la prima foto (evento `AllegatoConfermato` di `allegati/`) o il DDT, e riempie solo
  i campi vuoti; la scheda mostra lo stato della lettura e «Leggi con IA». Il modulo `ia/` accetta immagini e PDF
  (`MessaggioIa.attachments`) e risposte solo JSON (`RichiestaIa.jsonOutput`).
  Il materiale usato (1.14c, ADR 0046) sta in `materiale-usato.page.ts` e scrive movimenti `out` con
  `MaterialeUsatoService`; la giacenza è calcolata nella query dell'elenco.
- **Fornitori, Indagine di mercato** (voce 1.18a, [modulo](moduli/fornitori.md)): `indagine.page.ts` (rubrica per
  iniziale, ricerca con tutte le parole, categorie con i conteggi, «Da completare») e `azienda.dialog.ts` in
  `features/fornitori/`, regole pure in `fornitori.regole.ts`, export xlsx in `fornitori.esporta.ts`; tabella Dexie
  `suppliers`, che conserva anche le aziende trovate negli altri moduli (id `da-completare:<nome normalizzato>`).
  Nel backend il pacchetto `fornitori/` calcola l'elenco unico unendo `suppliers` ai nomi scritti come testo negli
  altri moduli (una query SQL, nessuna dipendenza dai loro pacchetti). «Compila in automatico» (voce 1.18a2):
  `LetturaAziendaService` manda all'IA solo il documento scelto (foto o PDF come allegato, fattura XML e testo
  incollato come testo, massimo 10 MB) e risponde con i campi letti, senza salvare; il confronto con la scheda
  (campi vuoti riempiti, valori diversi da scegliere) è in `confrontaLettura` di `fornitori.regole.ts`. I documenti
  della scheda sono allegati con `entityType = suppliers` (`DocumentiFornitoreConfig`).
- **Elenco unico** (voce 4.6a, ADR 0068): `shared/elenco/elenco.component.ts` (`app-elenco`) è il modello delle
  pagine-elenco (tabella ordinabile, filtri, ricerca, selezione, tastiera); il dettaglio va in un `mat-drawer` con
  rotta figlia senza componente. Prima pagina: Parco attrezzature. Il filtro iniziale può arrivare dall'indirizzo
  (`?filtro=<chiave del chip>`, voce 4.8), per i link già filtrati della dashboard.
- **Attrezzature** (voce 1.16, [modulo](moduli/attrezzature.md), ADR 0046): `attrezzature.page.ts` serve parco,
  inventario e noleggi (modo dalla rotta), `segnalazioni.page.ts` le segnalazioni; tabelle Dexie `equipment`,
  `equipment_reports`, `material_movements`. Nel backend il pacchetto `attrezzature/` tiene le quantità caricate
  coerenti (blocco di riga) e manda le notifiche delle segnalazioni con `NotificaService`. Fatture di manutenzione
  (voce 1.16e, pagina `features/fornitori/fatture.page.ts` con `fattura.dialog.ts`, tabella Dexie
  `equipment_maintenance_invoices`): righe per mezzo in JSONB, lettura con IA in `LetturaFatturaManutenzioneService`,
  allegati con `entityType = equipment_maintenance_invoices`; il salvataggio aggiorna la prossima manutenzione e chiude
  la segnalazione collegata, la scheda del mezzo mostra la sezione «Manutenzioni» (importi solo con
  `fornitori-fatture`).
- **Fornitori, richieste di offerta** (voce 1.18b, [modulo](moduli/fornitori.md)): `offerte.page.ts` (schede con i
  numeri-filtro e la barra dei sei passi di `passi-richiesta.component.ts`), `richiesta.dialog.ts` (nuova richiesta con
  righe dall'Elenco materiali o libere), `dettaglio-richiesta.dialog.ts` (azioni per ruolo e stato, aziende «Adatte»,
  offerte con prezzo per riga, ordine, messaggi, documenti); regole pure in `offerte.model.ts`, tabelle Dexie
  `quote_requests` e `quote_request_events`. Nel backend `RichiestaOffertaService` controlla ogni passaggio di stato
  (422 se non più ammesso quando arriva dalla coda) e manda le notifiche all'ufficio (chi ha `quote-requests:manage`),
  al richiedente e, all'ordine, al responsabile del cantiere.
- **Contabilità** (voci 1.17a-b, [modulo](moduli/contabilita.md), ADR 0049): `costi-industriali.page.ts` mostra il
  calcolo del server per cantiere e periodo (mese o «dal…») con riepilogo SG %, utile % e totale generale, costi a
  mano, esportazione e modello Excel; `passiva.page.ts` e `sal.dialog.ts` i SAL dei subappaltatori per ditta, con
  importo proposto dal progressivo, ripartizione WBS, fornitura e posa, allegati e lucchetto. Tabelle Dexie
  `site_costs`, `subcontract_sals`, `accounting_views` (ultimi calcoli e dati del contratto). Nel backend il
  pacchetto `contabilita/` legge ore, DDT e attrezzature con query proprie e applica le regole contro il doppio
  conteggio; conferma, sblocco e pagamento dei SAL richiedono `accounting:approve`.
  Voci 1.17c-d (ADR 0050): `attiva.page.ts` e `documento.dialog.ts` (SAL, fatture, liste in economia, riserve,
  accordi bonari, incassi, Excel delle riserve); `situazione.page.ts` con `storico-situazioni.component.ts` e
  `situazione.dialogs.ts` (situazione «a tutto il…», colonne contabile e rettificata calcolate da
  `situazione.model.ts`, lucchetto con fotografia dei numeri del server, Excel con `write-excel-file` e PDF). Tabelle
  Dexie `active_documents`, `site_statements` (version 14).
- **Menu di navigazione**: un'unica definizione tipizzata (`core/layout/menu.config.ts`: voce, icona,
  rotta, permesso, funzionalità di piano, figli) da cui `filtraMenu` ricava le voci consentite (i gruppi
  rimasti vuoti spariscono) e `rotteSegnaposto` le rotte «In arrivo» dei moduli non ancora esistenti, con
  `permissionGuard`/`featureGuard`. La visibilità usa solo permessi (due per ogni voce con pagina, `<voce>:view` e `<voce>:edit`,
  da `VociMenu` nel backend, più quelli già esistenti; `roles:manage` apre anche le API dei ruoli), mai il nome del ruolo; il backend resta la protezione. Tre
  disposizioni a scelta dell'utente (`LayoutService`, scelta dal menu del profilo `MenuProfiloComponent`, preferenza
  in `localStorage` `civil-beefy.layout`): barra laterale chiara con ricerca rapida, riducibile alle icone, barra
  orizzontale con tendine, oppure pannello tonale a tre stati (aperto, icone, chiuso; `MenuPannelloComponent`, ADR 0061). Il profilo sta solo nel menu utente in alto a destra.
  Barra superiore leggera (voce 4.7a): su PC al massimo cinque elementi, cioè logo, cantiere corrente (riquadro con
  etichetta «Cantiere» e codice), indicatore di sincronizzazione, notifiche e menu del profilo. Il menu del profilo
  raccoglie azienda («Dati dell'azienda» per chi ha `company:manage`), tema e disposizione del menu.
  Sul telefono (sotto i 760 px, voce 4.7b) una barra in basso (`NavigazioneBassoComponent`) porta le destinazioni di
  tutti i giorni: le voci di `menu.config.ts` con la proprietà `mobile` (Oggi, Rapportino, Ore, Mezzi), filtrate per
  permesso e piano come il menu, più «Altro» che apre la ricerca rapida (Ctrl K). La barra sta nel flusso della
  cornice, quindi il contenuto non le finisce sotto, e occupa lei l'area sicura in basso; i messaggi brevi si alzano
  sopra la barra (classe `con-navigazione-basso` sul `body`).
- **Cantiere corrente** (ADR 0064): si sceglie nell'intestazione (`core/cantiere-corrente/`) tra i cantieri visibili
  all'utente, scelto da sé se è uno solo; le pagine di cantiere leggono `CantiereCorrenteService.id` e non hanno una
  propria scelta del cantiere. La scelta resta nei metadati locali (IndexedDB) e si cancella all'uscita.
- **Marchio**: tema Material 3 di prodotto; nome, logo e colore principale personalizzabili per
  installazione da `config.json` (`BrandingService`). Font e icone inclusi nell'app.
  Il logo di prodotto (`LogoComponent`) è disegnato in SVG con le variabili di sistema: marchio
  esagonale + nome in due parti, con l'ultima parola nel riquadro giallo dell'accento.
- **Tema chiaro/scuro**: la palette usa `light-dark()` e segue `color-scheme`; `TemaService` lo imposta
  (chiaro, scuro, come il dispositivo) e ricorda la scelta in `localStorage` (`civil-beefy.tema`).
  Scelta nel menu del profilo dell'app; selettore nella console e nella pagina di accesso.
- **Telefoni**: sotto i 700px le tabelle `mat-table` diventano elenchi di schede (CSS in `styles.scss`;
  `TabelleResponsiveService` copia le intestazioni in `data-label`); dialoghi a tutta larghezza.
  - **Web**: nessun service worker ([ADR 0057](decisioni/0057-web-senza-service-worker.md)): ogni caricamento prende l'ultima versione, l'uso offline è delle app.
  - **Desktop**: la stessa build incapsulata da **Tauri 2** (`apps/desktop`), installer Windows.
  - **Android**: la stessa build e lo stesso progetto Tauri, pacchettizzati come APK firmato
    ([ADR 0011](decisioni/0011-app-android.md)) e distribuito dalla pagina `/app-desktop` del
    server; l'APK sta nello storage S3 dei rilasci e lo serve un URL firmato dall'API
    ([ADR 0024](decisioni/0024-apk-su-storage-s3.md)), anche gli installer Windows. Desktop e Android condividono il modo di riconoscersi
    (`isPackagedDesktopApp()`), la scelta del server al primo avvio e il client OIDC
    `civil-beefy-desktop`.
  - **iOS**: ancora lo stesso progetto Tauri, IPA caricato su TestFlight dal workflow manuale
    `ios.yml`; non passa dallo storage S3 ([ADR 0028](decisioni/0028-app-ios-testflight.md)).
- Il frontend nasconde la UI non inclusa nel piano (`*appHasFeature`, `featureGuard`) o non
  consentita dal ruolo (`*appHasPermission`, `permissionGuard`), ma **non è una protezione**:
  ogni controllo vale solo se ripetuto nel backend.
- **Configurazione a runtime**: URL dell'API e del provider di identità arrivano da `config.json`
  caricato all'avvio (in Docker è generato dalle variabili d'ambiente del container). La stessa
  build serve quindi qualsiasi installazione o cliente; le app desktop e Android conservano l'ultima
  configurazione per l'avvio offline.

## App desktop

Dettagli: [ADR 0004](decisioni/0004-app-desktop.md) e `apps/desktop/README.md`.

- Tauri 2 incapsula la build web; l'app riconosce a runtime di girare nell'app installata.
- **Distribuzione**: gli installer (setup `.exe` e MSI) sono costruiti da *Pubblica desktop* e caricati
  nello storage S3 dei rilasci ([ADR 0024](decisioni/0024-apk-su-storage-s3.md)); il server li offre alla
  pagina pubblica `/app-desktop` con URL firmati (`GET /api/releases/windows`), insieme all'indirizzo
  del server da inserire al primo avvio.
- **Un installer per tutti i clienti**: al primo avvio l'utente indica l'indirizzo del server,
  l'app scarica `config.json` da lì e conserva l'ultima copia per l'avvio offline.
- Login con il client Keycloak `civil-beefy-desktop`; l'API accetta le origini di Tauri via CORS.

## Offline e sincronizzazione

- **ID generati dal client**: UUID v7 (ordinabili nel tempo), così un record creato offline
  ha già il suo id definitivo e non servono rimappature.
- **Outbox**: ogni scrittura locale aggiorna il dato in IndexedDB e accoda un'operazione
  (`entity`, `operation`, `payload`, `createdAt`, `attempts`) nella tabella `outbox`.
  I componenti non chiamano direttamente le API di scrittura: passano da `SincronizzazioneService.enqueue()`.
- **Invio (`flush`, implementato)**: la outbox viene inviata in ordine di creazione con
  `PUT /api/{entità}/{id}` (creazione o modifica) e `DELETE /api/{entità}/{id}`; le voci confermate
  vengono rimosse. Errori di rete, 5xx, 401, 408 e 429 fermano l'invio (si riprova al ritorno
  della connessione o al successivo caricamento); gli altri 4xx sono errori definitivi: la voce
  resta in coda con `lastError` e l'invio prosegue. Le API di scrittura sono **idempotenti**
  (stesso id = stessa operazione), così un reinvio non crea duplicati: anche il `DELETE` risponde
  `204` se il record non esiste o era già cancellato, così una voce non resta bloccata in coda.
- **Da rivedere** (voce 1.16m): quando una risorsa si contende tra dispositivi offline (es. lo stesso mezzo
  caricato su due cantieri) vale il primo arrivato. Il secondo riceve un `409` con `type`
  `urn:civil-beefy:gia-impegnato` (`GiaImpegnatoException`) e `detail` leggibile: la voce resta in coda con
  `daRivedere.motivo`, non riparte da sola, blocca le modifiche successive dello stesso record e conta tra quelle
  che aspettano una scelta (`conflicts`). Chi l'ha fatta riceve un avviso sul suo dispositivo e sceglie «Riprova» o
  «Rinuncia» (`rivedi()`) nella finestra «Modifiche da rivedere» o nella pagina del modulo. Resta solo sul
  dispositivo (scelta di Alex del 19/12/2026): niente tabelle né notifiche sul server.
- **Azioni annullabili** (roadmap 4.2): `enqueue(…, { ritardoMs })` accoda una voce con `nonPrimaDi`;
  `flush` la salta, insieme alle voci successive dello stesso record, finché il tempo non è passato,
  e allo scadere invia da solo. Fino ad allora `ritira(id)` toglie la voce e il servizio dell'entità
  rimette la copia locale: è l'«Annulla» del messaggio (`AvvisiService.conAnnulla`, 10 s; la voce parte
  dopo 12 s). Le pagine usano `AvvisiService.annullabile()` con `rimuoviAnnullabile`/`annullaRimozione`
  (`shared/rimozione-annullabile.ts`). Se l'app si chiude prima, la voce resta in coda e parte al giro successivo.
  Non si rendono annullabili le azioni con effetti sul server che non si ritirano (utenti e ruoli in Keycloak, invii).
- **Cancellazione logica** ([ADR 0018](decisioni/0018-cancellazione-logica.md)): `DELETE` valorizza
  `deleted_at` e lascia la riga in tabella come **tombstone**; le letture escludono i record
  cancellati. È l'unico modo di dire a un dispositivo rimasto offline che un record non esiste più:
  con una cancellazione fisica non resterebbe niente da sincronizzare. Un `PUT` successivo riattiva
  il record (last-write-wins), senza toccare `created_at`/`created_by`.
- **Chi ha scritto**: ogni tabella di dominio ha `created_by`/`updated_by` (claim `sub`; NULL per i
  processi di sistema) e `version` per il blocco ottimistico (`@Version`); un conflitto diventa
  `409`.
- **Liste** ([ADR 0014](decisioni/0014-liste-paginate.md)): convenzione unica per ogni entità con
  un elenco — `GET /api/<entità>?page=&size=&sort=&q=`, risposta `PaginaDto<T>` esplicita
  (`content`, `page`, `size`, `totalElements`, `totalPages`), indice `(tenant_id, <ordinamento
  predefinito>)`. Online, la pagina chiama questo endpoint; se il server non risponde, ricade sulla
  copia locale mantenuta dal cursore di sincronizzazione (sotto), con paginazione e ricerca
  calcolate lato client come esperienza degradata (la pagina di ogni entità). La paginazione
  **non** è il meccanismo di sincronizzazione: quello resta `pullChanges` (sotto), a cursore.
- **Ricezione**: `GET /api/sync/changes?cursor=&limit=` (voce 1.2), sincronizzazione incrementale
  lato server. Il cursore è **per entità** `(updated_at, id)`, codificato in un'unica stringa
  opaca (base64url di un JSON interno, il client non la interpreta): assente per un'entità,
  equivale a "dall'inizio dei tempi" (tombstone compresi), senza un caso speciale per la prima
  sincronizzazione. La risposta ha una chiave per entità (oggi `attachments`; ogni entità di dominio si
  aggiunge in `SincronizzazioneService`) — ma **solo** se l'utente ha il permesso di lettura corrispondente
  (l'assenza della chiave è il segnale, non un array vuoto); ogni riga porta `id`, `updatedAt`,
  `version`, `deleted` e, se non cancellata, `data` con lo stesso Dto della sua API REST (un campo riservato si
  nasconde nel Dto con un permesso dedicato, come per le righe di dominio). Interroga `limit + 1` righe per sapere se ce ne
  sono altre senza una `COUNT` a parte; `hasMore` è vero se almeno un'entità ha raggiunto il
  limite, e va richiamato con il nuovo cursore finché non torna falso. `notifications` resta
  fuori: non ha `updated_at`/`deleted_at` (registro di soli inserimenti, stato di lettura a
  parte) e ha già un proprio canale (la campanella). **`pullChanges` nel client (voce 1.3,
  implementata)**: `SincronizzazioneService.pullChanges()` tiene un solo cursore in `syncState` (il backend lo
  codifica già per entità, al client basta passarlo indietro intero) e lo salva dopo ogni pagina,
  così un errore a metà non perde il progresso fatto. Applica le righe alle tabelle Dexie
  corrispondenti (`bulkPut` per le righe attive, `bulkDelete` per i tombstone), aggiungendo
  `tenantId` dal profilo corrente come fanno i servizi delle entità; la tabella locale ha lo stesso nome
  dell'entità del backend (es. `order_lines`), un'entità senza tabella locale
  viene ignorata con un log, senza bloccare le altre. Un id ancora in `pendingByEntity()` (una
  modifica locale non ancora inviata) non viene toccato. Parte al login (`ShellComponent`), ogni
  due minuti a schermo visibile, al ritorno della connessione e al ritorno dell'app in primo piano
  (nelle WebView di Android e iOS l'evento `online` non è affidabile), sempre dopo `flush()`.
  Un `401` durante l'invio fa rinnovare il token con `AutenticazioneService.rinnova()` e ripete la
  richiesta: dopo un lungo periodo offline il rinnovo automatico di oidc-client-ts non si riarma da
  solo. Un solo indicatore di sincronizzazione nella barra superiore
  (`IndicatoreSincronizzazioneComponent`, voce 4.7a) unisce `pending()`, `conflicts()`, `esitoInvio()` e `online()`
  (eventi `online`/`offline` del browser) in tre stati con testo: «Tutto salvato», «N da inviare», «Offline».
  Con conflitti o un invio non riuscito diventa «N da risolvere» o «N non inviate». Le voci ritardate (`nonPrimaDi`)
  contano come da inviare, senza segnalare un problema. Il pannello di dettaglio spiega lo stato, mostra `esitoInvio()`
  (sessione scaduta, server non raggiungibile, modifica rifiutata dal server) e offre «Invia adesso» e «Risolvi i conflitti».
- **Conflitti**: con 50 utenti che modificano soprattutto la propria parte, i conflitti sono
  rari. Senza `If-Match` vale *last-write-wins* per record. Con `If-Match: "<version>"` (ADR 0029,
  attivo sulle entità che lo richiedono) una scrittura da una versione superata riceve `409` con lo stato del server
  e l'utente sceglie da «Risolvi i conflitti» nel pannello dell'indicatore di sincronizzazione. I casi critici (es. giacenze) andranno gestiti con operazioni di
  dominio invece che con sovrascritture di campi.

## Backend

- **Spring Boot 3.5**, Java 21, API REST stateless, autenticazione **OAuth2/OIDC** (JWT emessi da Keycloak).
- **PostgreSQL 17** con migrazioni **Flyway** (mai modificare una migrazione già applicata).
- Errori in formato RFC 9457 (`application/problem+json`), tradotti da `GestoreErroriApi` (`errori/`).
- **Monolite modulare** ([ADR 0023](decisioni/0023-monolite-modulare-nomi-italiani.md)): un solo
  servizio, un pacchetto per modulo, nomi in italiano. Le dipendenze vanno solo verso il basso e senza cicli:

  ```
  orchestrazione   sincronizzazione · piattaforma · utenti · demo · preferenzedashboard · cruscotto · errori · configurazione · salute
        ↓
  dominio          attrezzature · cantieri · maestranze · materiali · rapportini · contabilita · dashboard
        ↓
  trasversali      notifiche · allegati · ia · osservabilita
        ↓
  sicurezza        accesso · licenze · identita
        ↓
  fondamenta       tenant · condiviso
  ```

  `ArchitetturaModulareTest` (ArchUnit) fa fallire la build se si introduce un ciclo o una
  dipendenza verso l'alto. Per reagire a un modulo di livello pari o superiore si pubblica un evento
  (es. `UtenteRegistrato`, ascoltato da `notifiche`).

## Allegati

Decisione e motivazioni: [ADR 0016](decisioni/0016-archivio-allegati.md). L'API non fa mai da
proxy per i byte: `allegati/` controlla permesso, entitlement e tenant, poi emette un **URL
firmato** di breve durata (ordine di minuti) con `S3Presigner` (AWS SDK v2) — `PUT` per caricare,
`GET` per scaricare, verso un archivio compatibile S3 configurato per installazione (MinIO in
sviluppo, un fornitore europeo preferibile in SaaS per i dati personali). La tabella `attachments`
contiene solo i metadati (nome originale, tipo MIME, dimensione, `sha256`, entità e id a cui è
appeso, chiave nell'archivio `<tenant_id>/<entità>/<id-entità>/<id-allegato>`), con RLS come ogni
tabella di dominio. Caricamento in due passi, pensato per l'uso offline: `POST
/api/attachments/upload-url` valida tipo MIME (elenco ammesso) e dimensione ed emette l'URL
firmato, senza scrivere ancora nulla; dopo che il client ha caricato i byte, `PUT
/api/attachments/{id}` conferma i metadati — idempotente, compatibile con il reinvio generico
dalla outbox. La cancellazione di un oggetto nell'archivio quando l'allegato viene cancellato
logicamente resta un processo a parte, non ancora costruito (ADR 0016, "punti noti ancora
aperti").

**Lato client** (`core/allegati/AllegatiService`, componente `app-attachments`): un file scelto o
scattato con la fotocamera resta in IndexedDB (`pendingUploads`, con i byte) e compare subito in
elenco. Appena c'è connessione (evento `online`, avvio dell'app, apertura dell'elenco) si chiede
l'URL firmato, si carica il file direttamente sull'archivio e **solo dopo** si accoda la conferma
nella outbox: la outbox non carica mai byte. I metadati si sincronizzano come ogni entità
(`attachments` in `GET /api/sync/changes`, tabella `attachments`); i byte si scaricano su richiesta
e restano in `fileCache`, limitata a 100 MB (esce il file aperto meno di recente; i file in attesa
di invio non escono mai). Le tre tabelle si svuotano all'uscita (`DatiLocaliService.clear()`). Il
bucket deve ammettere l'origine dell'app con una regola CORS (`docs/deploy-cloud.md`, §10).

## Identità e profilazione

Dettagli e motivazioni (anche per la rivendita): [ADR 0003](decisioni/0003-identita-keycloak.md).

- **Keycloak 26**, realm `civil-beefy` versionato in `infra/keycloak/realm` (configurazione come codice).
- La web app usa il flusso **Authorization Code + PKCE** con `oidc-client-ts` (client pubblico
  `civil-beefy-web`, nessun segreto nell'app); il token viaggia come `Authorization: Bearer`.
- L'API valida firma, issuer e audience (`civil-beefy-api`) e legge solo claim neutri:
  `sub`, `preferred_username`, `name`, `email`, `tenant_id`.
- **Dati dell'azienda dalla Proprietà** (ADR 0056): `company:manage` apre `GET/PUT /api/company/profile` (popup dal nome
  azienda). La RLS di `tenant_profiles` lascia al tenant solo `SELECT`/`UPDATE` della propria riga; ogni modifica scrive un
  avviso in `platform_notifications`, mostrato dalla campanella della console con i campi cambiati. I due loghi
  (verticale e orizzontale, V40) si caricano sull'archivio S3 degli allegati con URL firmati, come gli allegati.
- **Profilazione** (ADR 0035): Keycloak gestisce solo l'identità (utenti, password, `tenant_id`); ruoli e permessi
  stanno nel database e `RuoloAutoritaConverter` li legge con `PermessiDaDatabase` (ruoli dell'utente nella sua azienda,
  senza il claim `roles`). Gli endpoint dichiarano il permesso con `@PreAuthorize`. Un utente senza ruoli nel database non ha permessi. `GET /api/me` restituisce profilo, tenant, ruoli
  e permessi dal database.
- Accesso a una funzione = **ruolo** dell'utente (permesso) **e** **piano** del tenant (entitlement).
- Ruoli per azienda nel database ([ADR 0035](decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md), voce 2.2,
  migrazione V7): `tenant_roles`, `tenant_role_permissions`, `user_roles`, `audit_ruoli`, tutte con RLS (il registro
  è di sola aggiunta; policy dedicate per la console `platform-admin` e per il riconciliatore `riconciliatore-ruoli`,
  che non vede le assegnazioni). I modelli dei ruoli standard sono dati nel codice (`accesso/ModelliRuolo`) e
  `RuoliAziendaService` li copia in ogni azienda (creazione, tenant demo, avvio per quelle esistenti). Nessuna
  `PermessiEffettiviService` calcola i permessi dal database (unione dei ruoli; ruolo di sistema = tutto il
  catalogo; cache Caffeine 60 s, fail-closed) e `PermessiDaDatabase` li concede (claim dei ruoli ignorato); il
  contratto `AmbitoDati`/`AmbitiDati` dice quali risorse vede un utente (ripiego `AmbitoDatiNucleo`, nessun dominio
  ancora). Metriche: `civilbeefy.permessi.letture_fallite` e `civilbeefy.permessi.codici_sconosciuti`; se la lettura fallisce l'utente non ha
  permessi (503 da `PermessiNonDisponibiliFilter`). Il backfill dal provider (voce 2.4) e le sorgenti `claim` e `ibrido`
  sono stati tolti con la voce 2.10.
  API dell'azienda (voce 2.5, `accesso/GestioneRuoliController` e `GestioneRuoliService`, `/api/roles`, permesso
  `roles:manage` assegnato per impostazione solo al ruolo di sistema): crea, modifica ed elimina i ruoli, assegna e
  toglie ruoli agli utenti. Ogni scrittura è una transazione con blocco di riga sull'azienda (`SELECT … FOR UPDATE`),
  che rende atomico il controllo «resta almeno un titolare del ruolo di sistema»; nessuna escalation (solo ciò che
  chi agisce ha già; il ruolo di sistema lo assegna e lo toglie solo un titolare); un permesso escluso dal piano non
  si aggiunge a un ruolo (`DefinizionePermesso.funzionalita`); scrive in `audit_ruoli` con origine `tenant_admin`
  fissa e, dopo il commit, espelle la cache di `PermessiEffettiviService`.
  Console di piattaforma (voce 2.6, `PiattaformaService` → `GestioneRuoliService.Piattaforma`, solo `platform-admin`):
  `GET/PUT/DELETE /api/platform/tenants/{id}/roles[/{name}]` (stesso formato di prima, ora sul database),
  `GET …/roles/assignments`, `PUT/DELETE …/roles/{code}/users/{userId}` e il rimedio di emergenza
  `POST …/users/{userId}/emergency-owner`. Riusa le regole della 2.5 (blocco di riga, ultimo titolare, piano, codici
  riservati) con origine `platform_admin` fissa, nessuna regola di escalation, e riga in `platform_audit` nella
  stessa transazione. `updateUser`/`createUser` scrivono tutti i ruoli solo nel database (`Piattaforma.impostaRuoli`);
  al provider vanno solo i dati dell'utente. I ruoli personalizzati hanno nella console il nome `<sigla>.<nome>`.
  Riconciliatore dei modelli (voce 2.8, `accesso/RiconciliatoreModelli`): all'avvio (`RiconciliatoreModelliAvvio`) e su
  richiesta dalla console (`POST /api/platform/tenants/{id}/roles/reconcile` e `POST /api/platform/roles/reconcile`,
  anteprima di default, `apply=true` per scrivere, riga `roles.reconcile` in `platform_audit`) porta i ruoli standard non
  personalizzati all'ultima versione del modello (`template.upgrade`, origine `system`, cache espulsa dopo il commit),
  segnala una volta per versione quelli personalizzati (`template.flagged`, colonna `flagged_template_version`) senza
  toccarli, aggiunge i modelli nuovi (`assicuraRuoli`) e cancella dai ruoli i permessi tolti dal catalogo
  (`catalog.cleanup`). Lavora con il worker `riconciliatore-ruoli` (policy RLS solo su `tenant_roles`,
  `tenant_role_permissions`, `audit_ruoli`; DELETE solo sui permessi dei ruoli; mai `user_roles`). L'amministratore
  dell'azienda vede la differenza nella pagina dei ruoli e decide con `PUT /api/roles/{code}/template-update`
  (`apply` o `ignore`, per una versione precisa; `ignored_template_version` ricorda la scelta).
  Utenti dell'azienda (voce 2.7, `utenti/UtentiAziendaService` → `GestioneRuoliService`): `GET/POST/PUT /api/users` e
  `GET /api/users/roles` leggono e scrivono le assegnazioni nel database (`user_roles`), con le stesse regole della 2.5
  (nessuna escalation, ultimo titolare, audit `tenant_admin`, cache espulsa dopo il commit); l'invito verifica i ruoli
  prima di creare l'utente nel provider. Un utente può avere più ruoli (permessi = unione); il provider non ha ruoli.
  `PiattaformaService.createTenant` assegna il ruolo di sistema a
  `<sigla>.admin` (audit `platform_admin`; se fallisce l'azienda non nasce). Frontend: `features/ruoli/` (pagina,
  editor per modulo e livello, logica pura in `permessi-editor.ts`).
- L'attributo `tenant_id` lo modificano solo gli amministratori di Keycloak.
- Passkey facoltativa (ADR 0026): nel realm `civil-beefy` accesso con passkey (WebAuthn, conditional UI) accanto alla password, registrazione volontaria dalla console account (link «Aggiungi una passkey» nel profilo); il realm `piattaforma` resta password + OTP. Nessun cambiamento all'API.

## Console di piattaforma

Dettagli: [ADR 0010](decisioni/0010-console-piattaforma.md) e [guida](console-piattaforma.md).

**Anagrafica azienda** (voce 1.2, [modulo](moduli/anagrafica-azienda.md)): `tenant_profiles`,
`tenant_contacts` e `tenant_deletions` sono visibili solo a `app.worker = 'platform-admin'`. La creazione
di un'azienda è un'unica operazione (DB + account `<sigla>.admin` in Keycloak, con compensazione se il
provider fallisce); l'eliminazione definitiva cancella utenti e ruoli in Keycloak e file in S3
(`ArchivioAllegati`) prima del database, e lascia una voce minima ([ADR 0031](decisioni/0031-eliminazione-definitiva-azienda.md)).

**Condizioni economiche** (voce 1.5, [modulo](moduli/condizioni-economiche.md), [ADR 0033](decisioni/0033-storico-economico-senza-chiavi-esterne.md)):
cinque tabelle (V5) visibili solo a `app.worker = 'platform-admin'` e **senza chiave esterna** verso `tenants`:
lo storico sopravvive all'eliminazione definitiva (`tenant_economic_holders`). Il modulo `economia/`
(trasversale) ha regole e SQL (`EconomiaService`: generazione, incassi, storni, stato calcolato, riepilogo);
`piattaforma/` ha l'orchestrazione con `platform_audit` (`EconomiaPiattaformaService`, `EconomiaController`).
Condizioni e incassi sono immutabili (trigger). Voce 1.5a: dati e API; processo giornaliero, sospensione ed
email (1.5b) e schermate (1.5c) seguono.

**Contratto** (voce 1.3, [modulo](moduli/contratto.md), [ADR 0032](decisioni/0032-contratti-bucket-amministrazione.md)):
`tenant_contracts` e `tenant_contract_files` (V3) sono visibili solo a `app.worker = 'platform-admin'`. Il
modulo `contratti/` (trasversale) ha i metadati (`ContrattoService`) e l'archivio S3 dedicato
(`ArchivioContratti`, chiavi `S3_AMMINISTRAZIONE_*`); l'orchestrazione con transazione, worker e
`platform_audit` sta in `piattaforma/` (`ContrattiPiattaformaService`, `ContrattiController`). Caricamento in
due passi con URL firmato (dimensione e SHA-256 firmati) e conferma che li verifica con `HeadObject`; download
sempre `attachment` + `application/octet-stream`. L'eliminazione definitiva dell'azienda cancella il prefisso
`contratti/<tenant_id>/` prima del database.

```
amministratore ── realm "piattaforma" (password + OTP) ──▶ /console ──▶ /api/platform/** (catena propria)
                                                                          │ app.worker = platform-admin
                                                                          ├─▶ tenants, licenses, platform_audit (RLS dedicata)
                                                                          └─▶ IdentityAdmin ─▶ Keycloak Admin API
                                                                               (client di servizio: solo utenti del realm civil-beefy)
```

- Token accettati solo dal realm `piattaforma` con ruolo `platform-admin`; i token delle aziende sono rifiutati.
- I dati di dominio delle aziende restano invisibili alla console; ogni modifica va in `platform_audit`.
- Preferenze della Dashboard (voce 1.8b, `preferenzedashboard/`, livello orchestrazione; il pacchetto `dashboard/` è quello della console): tabella `dashboard_preferences` (V9, RLS per tenant, `add_sync_columns`, unicità parziale `(tenant_id, user_id) WHERE deleted_at IS NULL`). `GET /api/dashboard/preferences` (le proprie; `204` se mancano), `PUT /{id}` upsert idempotente, `DELETE /{id}` cancellazione logica idempotente (`204`). Nessun permesso: `isAuthenticated()` e filtro per `sub`; l'id di un altro utente dà `404` al `PUT` e `204` al `DELETE`, senza rivelare nulla. Un secondo dispositivo con un altro id sostituisce la disposizione (vince l'ultima scrittura). Il `layout` (`versione`, `blocchi[]` con `id`, `visibile`, `ordine`, `dimensione`) è validato in `ValidatoreLayout` (campi ammessi, max 100 blocchi, 20 KB); errore → `400`. Non è nel feed `GET /api/sync/changes` (che è per tenant e mostrerebbe i dati degli altri utenti): il client le legge con la `GET` propria.
- Numeri della Dashboard (voce 1.8d, `cruscotto/`, livello orchestrazione, [ADR 0048](decisioni/0048-numeri-della-dashboard.md)): nessuna tabella; query SQL proprie (`NamedParameterJdbcTemplate`) sulle tabelle di ore, rapportini, compiti, DDT, movimenti di materiale, attrezzature e cantieri, senza dipendere dalle classi di quei moduli. Ogni query filtra per `tenant_id` (oltre alla RLS) e per l'ambito dei cantieri (`AmbitiDati`, tipo `cantiere`). Un endpoint per blocco, con il permesso del blocco; importi e costi solo con `home-numeri:view` e `home-costi:view` (il semaforo dà i livelli a chi vede l'elenco cantieri, i numeri dei costi solo con `home-costi:view`). Costi del semaforo: costo a mano della scheda finché non c'è la Contabilità 1.17a; fatturato: campo a mano finché non c'è la 1.17c.
- Errori dell'API ([ADR 0034](decisioni/0034-errori-console-piattaforma.md)): `RegistroErroriAppender` (Logback) raccoglie `WARN`/`ERROR` in una coda limitata, `ScrittoreErrori` li scrive in `platform_errors` con il worker `error-log` e li cancella dopo 30 giorni; la console li legge con `platform-admin` (`registroerrori/`, solo lettura). Le eccezioni non gestite le registra `ContestoLogRichiestaFilter` con `request_id` e `tenant_id` ancora nel contesto.
- Ruoli personalizzati per azienda (ADR 0025, superata dall'ADR 0035): stanno nel database; Keycloak non ha ruoli né il client `civil-beefy-ruoli`. L'adattatore `identita` gestisce solo gli utenti.
- Gestione utenti da parte dell'azienda (ADR 0027): `/api/users/**` con `users:manage`, azienda sempre dal token; inviti con il link di Keycloak (`execute-actions-email`, SMTP del realm configurato da `keycloak-setup`), disattivazione che chiude le sessioni, registro `audit_utenti`.
- Un'azienda sospesa viene bloccata nel `TenantFilter`; il limite di utenti della licenza è applicato.
- Facoltativo `ADMIN_ALLOWED_IPS` in Caddy per console, login degli amministratori e console di Keycloak.

## Installazione e rilasci

Dettagli: [ADR 0002](decisioni/0002-deploy-target.md), [guida VPS](deploy-cloud.md) e [guida cloud](deploy-cloud.md).

- Produzione su un server Linux con Docker Compose, raggiunto via SSH: un VPS o una
  macchina cloud (amd64 o arm64). Stessi file e stesso workflow:
  Caddy (HTTPS automatico) → web, `/api` → API, `/sso` → Keycloak; PostgreSQL per app e Keycloak.
- A ogni push su `main`, *Release immagini* costruisce le immagini di API e
  web per amd64 e arm64 (`sha-<commit>`), poi richiama *Deploy* per lo stesso commit, che attende
  l'**approvazione** nell'environment `production`, controlla la macchina, installa via SSH e
  verifica la salute ([ADR 0009](decisioni/0009-rilascio-continuo-con-approvazione.md)).
- *Prepara server* configura un server Ubuntu qualsiasi (aggiornamenti, firewall, SSH solo con
  chiave, Docker, `.env` con password generate sulla macchina, backup notturno), in modo idempotente.

## Osservabilità

Dettagli: [ADR 0022](decisioni/0022-osservabilita.md).

- **Log**: JSON su stdout (Logback + `logstash-logback-encoder`), un campo per profilo diverso da
  `dev` (dove restano leggibili a schermo). Ogni riga porta `request_id` (generato o propagato
  dall'header `X-Request-Id`, restituito anche in risposta) e `tenant_id` quando presente — messi
  in MDC da `ContestoLogRichiestaFilter` (`it.civilbeefy.api.osservabilita`), registrato subito
  dopo `TenantFilter`.
- **Metriche**: Micrometer + Prometheus, `GET /actuator/prometheus`. Non richiede un JWT (un
  raccoglitore di metriche non ne ha uno), ma non è instradato da Caddy fuori dalla rete
  amministrativa: stesso `ADMIN_ALLOWED_IPS` di `/console` e `/api/platform/**` (vedi Caddyfile).
- **Pila di raccolta e dashboard** ([ADR 0037](decisioni/0037-log-e-metriche-loki-prometheus-grafana.md), voce 3.4):
  Alloy legge i log dei container tramite `socket-proxy` (solo lettura) e li invia a Loki (14 giorni);
  Prometheus legge `/actuator/prometheus` dalla rete interna con scoperta DNS di `api` (entrambe le repliche
  nel rilascio blu/verde) e conserva 30 giorni; Grafana su `/grafana` dietro Caddy, solo dalla rete
  amministrativa, con una dashboard e 3 allarmi via email provisionati da `infra/deploy/cloud/osservabilita/`.
  L'API pubblica `civilbeefy_richieste_total{tenant_id,esito}`. I log JSON non hanno i messaggi delle eccezioni
  (`StackTraceSenzaMessaggiConverter`). Volumi propri (`loki-data`, `prometheus-data`, `grafana-data`,
  `alloy-data`), senza backup.
- **Avviso sulla salute**: `AllarmiSaluteWatchdog` legge `HealthEndpoint` in-process (lo stesso
  aggregato di `/actuator/health`) una volta al minuto e avvisa gli amministratori
  dell'installazione solo sulla transizione (non a ogni controllo): sempre con un log `ERROR`, e
  via email a `HEALTH_ALERT_EMAIL` se impostata. Non è un'installazione per tenant: non passa da
  `NotificaService` né da `ContestoTenant`/`ContestoWorker`.

## Privacy

Dettagli: [ADR 0008](decisioni/0008-privacy-dati-sul-dispositivo.md) e [privacy-gdpr.md](privacy-gdpr.md).

- Solo cookie tecnici (Keycloak) e archiviazioni del browser necessarie; informativa nella pagina
  pubblica `/privacy`, link ai documenti del titolare da `config.json` (`legal`).
- Il database offline (IndexedDB) registra il proprietario `tenant_id:sub` (dal token): all'avvio si
  svuota se l'utente è cambiato; all'uscita `LogoutService` invia la outbox, chiede conferma se
  restano modifiche, poi lo svuota.
- Eventi di accesso di Keycloak conservati 90 giorni.

## Notifiche

Dettagli: [ADR 0005](decisioni/0005-notifiche.md).

- Notifiche di sistema e comunicazioni degli amministratori, a una persona, a un ruolo o a tutta
  l'azienda; una riga per destinatario con `read_at` e `acknowledged_at` (presa visione, ora del server).
- I destinatari si risolvono da una **rubrica locale** (`app_users`) aggiornata a ogni accesso dai
  claim del token, senza API del provider di identità. Al primo accesso un utente riceve le
  comunicazioni con presa visione ancora valide per la sua azienda o il suo ruolo.
- Canali: portale (campanella aggiornata ogni minuto, copia offline, letture e conferme via outbox)
  ed email (coda `email_deliveries`, invio pianificato con tentativi). In seguito: tempo reale (SSE)
  e push (Web Push, desktop, mobile).
- Il processo di invio email lavora per tutti i tenant con `app.worker = 'email-dispatcher'`:
  una policy RLS dedicata gli mostra solo la coda email.

## Multi-tenant

- Ogni tenant è un'**azienda cliente** (`kind=customer`) o un **tenant demo** (`kind=demo`).
- Ogni tabella di dominio ha `tenant_id UUID NOT NULL` con FK verso `tenants` e indice.
- **Row Level Security** su PostgreSQL, abilitata e forzata con `CALL enable_tenant_rls('tabella')`:
  la policy confronta `tenant_id` con `current_tenant_id()`, che legge `app.tenant_id`.
- Catena della richiesta:
  1. `TenantFilter` legge il claim `tenant_id` dal JWT (attributo utente in Keycloak) e lo mette in `ContestoTenant`;
  2. `DataSourceTenant` imposta `app.tenant_id` su ogni connessione presa dal pool
     (stringa vuota se manca il tenant: nessuna riga visibile, *fail-closed*);
  3. le policy RLS filtrano letture e bloccano scritture su altri tenant.
- L'applicazione si collega con un **ruolo non superuser** e non proprietario delle tabelle
  (`civil_beefy_app`, senza `BYPASSRLS`); le migrazioni usano un utente distinto.
- Le query applicative filtrano comunque per `tenant_id` (difesa in profondità).

## Tenant demo

- `PopolatoreTenantDemo` crea il tenant demo con licenza e dati di esempio quando
  `civil-beefy.demo.enabled=true` (default nel profilo `dev`, mai implicito in `prod`).
- `reset()` cancella i dati del tenant demo e ricarica quelli iniziali (da esporre a un
  job pianificato o a un endpoint amministrativo).

## Licenze ed entitlement

- Gli **entitlement** (piano, utenti massimi, funzionalità, quota AI, scadenza) sono
  commerciali e distinti dalle feature flag tecniche.
- Online: letti dalla tabella `licenses` del tenant tramite `AbilitazioniService`.
- Offline: **licenza firmata** (Ed25519) `base64url(payload).base64url(firma)`, verificata
  con la sola chiave pubblica (`VerificatoreLicenze`). La chiave privata resta fuori dal
  repository e dalle app distribuite; la generazione delle licenze è un processo separato.

## Assistente AI

- Chat nel frontend (`features/assistente`), disponibile solo con la funzionalità `aiAssistant`.
- Backend provider-agnostico: `ProviderIa` (implementazione di default `ProviderIaNullo`, 503)
  e `StrumentoIa` per le funzioni invocabili dal modello.
- I tool sono wrapper sottili sui servizi di dominio, eseguiti **con i permessi dell'utente
  e nel tenant corrente** (quindi sotto RLS). Le scritture richiedono **conferma esplicita**.
- Quota mensile da `aiQuotaMonthly`; ogni chiamata registra tenant, utente, modello, token e
  costo stimato (`ai_usage`).
- Ai provider si inviano solo i dati necessari al task, e solo se il tenant ha un contratto di
  elaborazione dati e la configurazione lo consente.
