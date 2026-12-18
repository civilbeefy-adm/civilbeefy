# UI/UX Review – Civil Beefy (applicazione web delle aziende)

Data: 18 dicembre 2026 · Ambito: `apps/web` (Angular 22 + Angular Material 3), tutte le aree del menu, PC e telefono, tema chiaro e scuro.
Metodo: lettura del codice (shell, menu, tema, 45 pagine, 27 finestre), controlli automatici con `grep` su tutto `src/app`, calcolo dei contrasti dei token reali, tre prototipi HTML verificati con Playwright (PC 1440 px, telefono 390 px, chiaro e scuro).

> **Assunzioni.** Non ho avviato l'app con backend e Keycloak: il giudizio sui flussi viene dai template e dagli stili, non da una sessione d'uso.
> Utenti considerati: **capocantiere e capisquadra** (telefono, all'aperto, rete scarsa), **ufficio tecnico e amministrazione** (PC, molti dati),
> **titolare** (panoramica). I prototipi rispettano i vincoli di `.claude/rules/web.md`: solo concetti traducibili in Angular Material, token `--mat-sys-*`,
> nessun font o icona da CDN.

## Executive summary

**Punteggio complessivo: 3,7 / 5.** È un gestionale curato sopra la media: un unico tema Material 3 generato dal marchio, tema scuro vero
(`light-dark()`), densità da scrivania con bersagli da 44 px sul telefono, skeleton, stati vuoti con azione, palette comandi (Ctrl K),
dashboard personalizzabile, tabelle che diventano schede sul telefono, 77 pulsanti-icona su 77 con etichetta accessibile, 90 regioni `aria-live`.
I limiti non sono estetici ma di **flusso**: il caso più comune in cantiere (aprire il rapportino di oggi senza rete) è bloccato; le pagine-elenco
usano due modelli diversi e aprono il dettaglio in finestre modali che nascondono l'elenco; nessuna azione si può annullare (100 snackbar, 0 con «Annulla»);
la pagina iniziale mostra numeri ma non la coda delle cose da fare.

## Scorecard

| Area | Voto | Note |
|---|:-:|---|
| Gerarchia visiva | 4 | Titoli Archivio stretti, accento giallo usato con misura. La barra superiore ha fino a 9 elementi di peso simile. |
| Tipografia | 4 | Inter + Archivio inclusi nell'app, cifre tabellari nelle tabelle, `text-wrap: balance`. Le misure in px sono quasi tutte di icone, non di testo. |
| Colore e contrasto | 4 | Testo sempre ≥ 5,9:1. Due incoerenze semantiche («ok» in blu, «da fare» in rosso) e bordi dei controlli a 1,7:1. |
| Layout e responsive | 3 | `.page` limitata a 1200 px anche su schermi da 1920 px; rapportino a colonna da 880 px pensata per il PC. |
| Componenti | 4 | Stati di caricamento, vuoto ed errore presenti quasi ovunque. Due modelli di elenco in parallelo. |
| Accessibilità | 4 | Skip link, focus visibile, etichette, `prefers-reduced-motion` diffuso. Restano struttura ARIA degli elenchi e tempi dei messaggi. |
| Usabilità (Nielsen) | 3 | Mancano annullamento (#3), riconoscimento delle voci «in arrivo» (#1, #4), coda delle priorità (#7). |
| Interazione e motion | 4 | Transizioni brevi e motivate; 4 file con transizioni senza regola per il movimento ridotto. |
| Form e dati | 3 | Moduli complessi in modali molto grandi; azioni di gruppo solo in alcune pagine; nessun ordinamento uniforme. |
| Performance percepita | 4 | Skeleton con la stessa geometria del contenuto, font e icone locali, lazy loading delle rotte. |

## Problemi rilevati

### 🔴 Critico

**C1. Il rapportino di un giorno mai aperto non si compila senza rete.**
`apps/web/src/app/features/rapportini/rapportino-giorno.page.ts:94` mostra «Rapportino non disponibile senza rete» con l'invito ad «aprire questo giorno almeno una volta con la rete».
In cantiere il primo accesso della mattina è proprio quello senza campo: l'utente principale della funzione più quotidiana trova un vicolo cieco
(euristica #9, aiutare a uscire dagli errori; #7, flessibilità). Tutta l'architettura offline (outbox, Dexie) c'è già: manca la bozza.
*Per chi:* capocantiere, capisquadra. *Da verificare con `analista-progettista`:* quali dati del server servono davvero per aprire una bozza (squadra, lavorazioni) e se bastano quelli del giorno precedente.

### 🟠 Alto

**A1. Nessuna azione si può annullare.** 100 chiamate a `MatSnackBar.open`, nessuna con azione «Annulla»; 22 usi del dialogo di conferma (`shared/dialogo-conferma.ts`).
Le conferme modali interrompono il lavoro e, ripetute, si confermano senza leggere. Per le azioni reversibili (dismettere un mezzo, togliere una persona, spostare) è più sicuro e più veloce eseguire subito con «Annulla» per 6 s; la conferma resta per ciò che non torna indietro (chiusura rapportino, invio SAL, eliminazione definitiva).

**A2. Messaggi che spariscono troppo presto.** Su 83 durate impostate, 51 sono ≤ 3000 ms (`duration: 3000` ×39, `2500` ×12; es. `features/cantieri/cantiere-scheda.page.ts:875`).
Un messaggio con un'azione dentro deve restare abbastanza da leggerlo e usarla (WCAG 2.2.1, tempo regolabile): minimo 6 s, oppure nessuna scadenza se contiene un'azione.
Manca un `MAT_SNACK_BAR_DEFAULT_OPTIONS` centrale: ogni pagina sceglie il suo tempo.

**A3. Dettaglio in finestre modali molto grandi.** 27 finestre, alcune sono pagine intere: `sal.dialog.ts` (859 righe), `attrezzatura.dialog.ts` (783), `documento.dialog.ts` (575), `persona.dialog.ts` (540).
La modale copre l'elenco: per confrontare due mezzi o correggere dieci righe si apre e chiude di continuo, e il dettaglio non ha un indirizzo da condividere.
Il pannello laterale (master-detail) con rotta figlia risolve entrambe le cose.

**A4. Due modelli di elenco.** 17 file usano `mat-table`, 9 elenchi a griglia con `role="list"`. Comportamenti diversi per tastiera, ordinamento, selezione e lettori di schermo:
ogni pagina nuova sceglie da capo. Vedi anche M1.

### 🟡 Medio

**M1. Intestazioni di colonna dentro `role="list"`.** `features/cantieri/cantieri.page.ts:151-152`, `features/attrezzature/attrezzature.page.ts:184-185`, `features/maestranze/personale.page.ts:194-195`:
la riga `.intestazione` è figlia di una lista ma non è un `listitem` (regola axe `list`), e i titoli di colonna non sono associati alle celle: chi usa un lettore di schermo sente valori senza sapere di quale colonna.
`features/materiali/elenco-materiali.page.ts:242-243` fa la cosa giusta con `role="table"`/`role="row"`. Correzione rapida: `aria-hidden="true"` sull'intestazione e `aria-label` nelle celle; correzione vera: A4.

**M2. Semantica dei colori incoerente.** In `styles.scss`: `.status.ok` (riga 249) e `.banner.success` (riga 226) usano il **blu** del marchio (`primary-container`), mentre il semaforo usa il verde `--app-success`;
`.status.todo` (riga 254) usa il **rosso** d'errore per «da fare» (es. «Non confermata» in `features/comunicazioni/riepilogo-comunicazione.page.ts:92`).
Il rosso deve restare per ciò che è sbagliato o scaduto; «da fare» è neutro o ambra. Manca un `--app-success-container` (esiste solo `--app-warning-container`).

**M3. Barra superiore affollata.** `core/layout/shell.component.ts:105-133`: logo, cantiere, azienda, conflitti, modifiche in coda, selettore layout, selettore tema, campanella, profilo.
Tema e disposizione del menu sono preferenze da usare una volta: stanno meglio nel menu del profilo. Conflitti e coda sono due facce dello stesso stato: un solo indicatore a tre stati.
Il cantiere corrente, che cambia il significato di ogni pagina, merita invece più peso.

**M4. Larghezza massima 1200 px.** `styles.scss:159`: su un monitor da 1920 px un terzo dello schermo resta vuoto proprio nelle tabelle con 6-8 colonne (contabilità, personale, DDT).
Per le pagine-elenco serve una variante fluida (es. `max-width: 1600px`), lasciando 1200 px alle pagine di lettura e ai moduli.

**M5. Bordi dei controlli a 1,7:1.** `--mat-sys-outline-variant` (#C1C7D0 su bianco: **1,70:1**; in scuro #41474F su #111417: **1,97:1**) è usato come unico contorno di controlli interattivi,
es. il pulsante di ricerca della dashboard (`features/dashboard/dashboard.page.ts:234`). WCAG 1.4.11 chiede 3:1 per i confini necessari a riconoscere un controllo:
`--mat-sys-outline` (#717880: **4,47:1**; scuro #8B919A: **5,82:1**) va bene. `outline-variant` resta perfetto per i separatori decorativi.

**M6. Voci «in arrivo» indistinguibili.** Le voci `segnaposto` del menu (`core/layout/menu.config.ts`, funzione `voce()`: Ferie e malattia, Richieste, Fornitori ×3, Archivio ×3) portano alla pagina «In arrivo»
senza alcun segno nel menu; la dashboard dedica una sezione ai blocchi futuri (`features/dashboard/dashboard.page.ts:205`). Esiste già l'opzione `nascondiSegnaposto` (`core/layout/menu.filter.ts:27`):
renderla predefinita, oppure marcare le voci con «presto» e `aria-disabled`.

**M7. Rapportino pensato per il PC.** `rapportino-giorno.page.ts` ha colonne da 880 px e un solo punto di rottura (760 px); ore inserite in campi, azioni principali in fondo alla pagina.
Al telefono, con guanti e sole: bersagli da 48 px, ore con − / +, «tutti presenti» in un tocco, barra d'azione fissa sotto il pollice (vedi prototipo).

### 🟢 Basso

**B1.** 4 file con transizioni senza regola `prefers-reduced-motion`: `features/materiali/carica-ddt.page.ts`, `features/dashboard/blocchi/accessi-rapidi.blocco.ts`,
`features/dashboard/blocchi/operativa-oggi.blocco.ts`, `core/cantiere-corrente/selettore-cantiere.component.ts`. Una regola globale in `styles.scss` le copre tutte.
**B2.** `core/layout/palette-comandi.dialog.ts:94`: il campo della palette ha `outline: none` senza un indicatore sostitutivo; basta un `:focus-within` sul contenitore.
**B3.** La palette cerca solo pagine: le azioni frequenti («Nuovo rapportino», «Registra ore», «Segnala guasto») e le entità (cantieri, mezzi) la renderebbero lo strumento più veloce dell'app.
**B4.** Importi a 4 cifre senza separatore (`5600 €` accanto a `54.000 €`): `Intl.NumberFormat('it-IT')` non raggruppa sotto 10.000 senza `useGrouping: 'always'`. Confermato in `shared/euro.ts:1` (`new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })`): basta aggiungere `useGrouping: 'always'`.

## Proposte

### Quick win (≤ 1 giorno ciascuno, nessuna libreria nuova)
1. **Snackbar centrali**: `MAT_SNACK_BAR_DEFAULT_OPTIONS` con `duration: 6000` e un servizio `avvisa(msg, { annulla })` che usa l'azione «Annulla» (A1, A2).
2. **Token semantici**: aggiungere `--app-success-container` / `--app-on-success-container` accanto a `--app-warning-container`; `.status.ok` e `.banner.success` in verde, `.status.todo` in ambra o neutro (M2).
3. **Bordi dei controlli**: `--mat-sys-outline` per i contorni dei pulsanti e campi personalizzati; `outline-variant` solo per i separatori (M5).
4. **Elenchi a griglia**: `aria-hidden="true"` sulle intestazioni dentro `role="list"` + etichetta nelle celle (M1, rimedio provvisorio).
5. **Movimento ridotto globale** e `:focus-within` nella palette (B1, B2).
6. **Voci segnaposto** nascoste per impostazione o marcate «presto» (M6).

### Miglioramenti strutturali
1. **Bozza offline del rapportino** (C1): aprire sempre una bozza locale partendo dal giorno precedente; etichetta «bozza sul telefono»; invio dall'outbox.
2. **Componente elenco unico** (A3, A4, M1, M4): `mat-table` + `MatSort` + selezione (`SelectionModel` del CDK) + filtri a chip con conteggi + ricerca con «/», dettaglio in `mat-drawer position="end"` con rotta figlia
   (`/attrezzature/parco/:id`), `cdk-virtual-scroll-viewport` oltre ~200 righe. Migrare una pagina alla volta, partendo da Parco attrezzature.
3. **Cornice** (M3): indicatore di sincronizzazione unico (allineato / N in coda / offline, con pannello di dettaglio), tema e layout nel menu profilo, cantiere corrente più evidente; su telefono barra in basso con le 4 destinazioni del cantiere.
4. **Annullamento al posto delle conferme** per le azioni reversibili (A1), con l'outbox che rende naturale annullare prima dell'invio.

### Visione
1. **Dashboard «Oggi»** orientata alle azioni: in testa la coda delle cose che aspettano l'utente (ore da approvare, scadenze, rapportini aperti, guasti), ognuna un link alla pagina già filtrata; poi i blocchi numerici attuali.
2. **Dettatura che propone, non scrive**: il «Detta o scrivi tutto» esistente diventa una lista di proposte da applicare una per una o tutte insieme (coerente con l'assistente IA già presente e con il controllo umano).
3. **Palette comandi come centro di comando**: pagine, azioni ed entità, con risultati raggruppati (estende `palette-comandi.dialog.ts`, che usa già il modello combobox corretto).
4. **Transizioni di navigazione** con `withViewTransitions()` del router Angular (nativo, nessuna libreria), rispettando il movimento ridotto.

## Prototipi

Apri `design-proposals/index.html` per vederli affiancati. Ogni file è autonomo, funziona offline e ha una piccola barra «Prototipo» per simulare gli stati.

| File | Cosa mostra | Cosa provare |
|---|---|---|
| [`shell-dashboard-v1.html`](shell-dashboard-v1.html) | Cornice a tre zone, menu per frequenza, dashboard «Da fare adesso» + blocchi, navigazione in basso sul telefono | Ctrl K (scrivi «ore»), cambio cantiere, menu profilo (tema, menu compatto), barra prototipo: caricamento / vuoto / errore / sync in coda / offline |
| [`elenco-attrezzature-v1.html`](elenco-attrezzature-v1.html) | Modello unico di elenco con pannello di dettaglio laterale | Clic su una riga poi ↑ ↓ (il pannello segue), Spazio per selezionare, «Dismetti» e poi «Annulla», «/» per cercare, ordinamento dalle intestazioni, densità |
| [`rapportino-mobile-v1.html`](rapportino-mobile-v1.html) | Rapportino al telefono con bozza offline, avanzamento, dettatura a proposte, chiusura con riepilogo | Microfono due volte → «Applica tutte», ore con − / +, «Tutti presenti», «Chiudi rapportino» |

Non ho fatto varianti «conservativa / audace» separate: le proposte sono già graduate per costo nella roadmap qui sotto, e i quick win non hanno bisogno di un prototipo.
Screenshot di controllo in `design-proposals/img/`.

**Tradurre in Angular** (senza toccare oggi il codice dell'app):
- *Elenco*: componente standalone `app-elenco` con input `colonne`, `filtri` e `righe` (signal), `MatSort` + `SelectionModel`; il dettaglio è un `<mat-drawer-container>` con `<router-outlet>` nel drawer, così l'URL identifica il mezzo aperto.
- *Indicatore di sincronizzazione*: `computed()` su `SincronizzazioneService.pending()`, `conflicts()` e lo stato della rete; il pannello è un `mat-menu` o un `CdkConnectedOverlay`.
- *Toast con Annulla*: servizio sopra `MatSnackBar`, che rimuove dall'outbox l'operazione se non ancora inviata o accoda l'operazione inversa.
- *Barra in basso*: `BreakpointObserver` già usato in `shell.component.ts`; voci prese da `MENU` con una proprietà `mobile: true`.
- *Token*: i nuovi `--app-*` vanno in `styles.scss` nel blocco `html` che già definisce `--app-warning-container`, con `light-dark()`.

## Design token proposti

I nomi `--mat-sys-*` sono quelli che l'app usa già (valori dalla palette generata da #0B5C8E / #F2B300): li riporto per completezza. Le righe in **grassetto** sono nuove.

| Token | Chiaro | Scuro | Contrasto verificato |
|---|---|---|---|
| `--mat-sys-primary` | #0B5C8E | #96CCFF | 7,15:1 su bianco · 10,89:1 su #111417 |
| `--mat-sys-on-surface` | #191C1F | #E1E2E7 | 16,27:1 su #F8F9FE |
| `--mat-sys-on-surface-variant` | #41474F | #C1C7D0 | 8,46:1 su #F2F3F8 · 10,87:1 su #111417 |
| `--mat-sys-outline` (bordo dei controlli) | #717880 | #8B919A | 4,47:1 · 5,82:1 (≥ 3:1 richiesto) |
| `--mat-sys-outline-variant` (solo separatori) | #C1C7D0 | #41474F | 1,70:1 · 1,97:1 (decorativo) |
| `--mat-sys-tertiary` / `on-tertiary` | #F2B300 / #1D1D1B | uguale | 9,02:1 (solo riempimento, mai testo su bianco: 1,87:1) |
| `--app-success` | #1B6B3A | #7FD99A | 6,54:1 · 10,82:1 |
| **`--app-success-container` / `--app-on-success-container`** | #D7F5DF / #0F4D28 | #0F3A1F / #B6F2C6 | 8,53:1 · 10,03:1 |
| `--app-warning` | #8A5A00 | #FFC94D | 5,93:1 · 12,07:1 |
| `--app-warning-container` / `on-` | #FFF1C7 / #4D3800 | #4D3800 / #FFE08A | 9,92:1 |
| `--mat-sys-error` | #BA1A1A | #FFB4AB | 6,46:1 · 10,89:1 |
| **`--app-control-border`** | = `outline` | = `outline` | alias per i contorni interattivi |

| Altro | Valori |
|---|---|
| Tipografia | Testo Inter Variable 14/1,45; titoli Archivio Variable 650, `font-stretch: 88%`; scala 12 · 13 · 14 · 16 · 19 · 22 · 28 |
| **Spazi** | `--app-space-1…6`: 4 · 8 · 12 · 16 · 24 · 32 |
| Angoli | come oggi: 6 · 8 · 12 · 16 · pieno |
| **Ombre** | `--app-shadow-1` (schede al passaggio), `--app-shadow-3` (menu, palette, toast) |
| **Movimento** | `--app-motion-fast` 120 ms, `--app-motion-medium` 220 ms, `--app-ease` cubic-bezier(.2,0,0,1); tutto azzerato con `prefers-reduced-motion` |
| Bersagli | 40 px su PC, 44 px sotto 700 px (come oggi); 48–64 px nel rapportino al telefono |

## Raccomandazioni librerie/stack

**Restare su Angular Material 3.** È già ben configurato, ha licenza MIT (rivendibile, ADR 0006), copre tutto ciò che serve ai prototipi
(`mat-table`, `MatSort`, `mat-drawer`, `MatSnackBar`, `mat-button-toggle`, `mat-chip`) e il CDK è già una dipendenza (`SelectionModel`, `cdk-virtual-scroll-viewport`, `CdkConnectedOverlay`, `LiveAnnouncer`).
Le regole del progetto escludono librerie UI nuove e colori fissi: le proposte sono state disegnate per rispettarle.

| Opzione | Pro | Contro | Effort | Parere |
|---|---|---|---|---|
| Material 3 + CDK (stato attuale) | Nessuna migrazione, licenza chiara, marchio del cliente a runtime già funzionante | Va scritto il componente elenco | basso | **Consigliata** |
| `withViewTransitions()` del router | Nativo in Angular, transizioni fluide tra elenco e dettaglio | Va escluso con movimento ridotto | 1 giorno | Sì, dopo il componente elenco |
| Tailwind / shadcn-like | Velocità di prototipazione | Duplica i token Material, contraddice `web.md` | alto | No |
| AG Grid / PrimeNG Table | Griglie potentissime | Licenze commerciali oltre certe funzioni, stile da riallineare | medio-alto | No, salvo esigenze tipo foglio di calcolo in contabilità (da ADR) |

## Roadmap suggerita

1. **Settimana 1 – quick win**: snackbar centrali con Annulla e 6 s; token success-container e correzione di `.status`; bordi a `outline`; elenchi a griglia accessibili; movimento ridotto globale; voci segnaposto. *Un'unica PR piccola, nessuna dipendenza.*
2. **Settimane 2-3 – rapportino in cantiere**: scheda in `docs/moduli/` con `analista-progettista` per la bozza offline; poi la pagina al telefono secondo il prototipo. *Voce di roadmap a sé (tocca dati offline).*
3. **Settimane 3-5 – componente elenco + pannello laterale**: prima Parco attrezzature, poi Personale, Materiali, Cantieri, DDT. Una pagina per PR.
4. **Settimana 6 – cornice**: indicatore di sincronizzazione unico, preferenze nel profilo, barra in basso sul telefono.
5. **Poi – dashboard «Oggi» e palette con azioni**: richiede un piccolo endpoint di riepilogo delle cose da fare per utente (oppure il riuso dei servizi esistenti come `OreDaVerificareService` e `DaGestireAttrezzatureService`, già importati in `shell.component.ts`).

Ogni passo che tocca il frontend passa dalle skill di progetto (`impeccable`, `frontend-design`, `ui-ux-pro-max`, `web-design-guidelines`) come chiede `.claude/rules/web.md`, con screenshot su PC e telefono, chiaro e scuro.

## I 3 interventi a maggior impatto

1. **Bozza offline del rapportino** – sblocca l'utente più frequente nel momento più frequente (mattina in cantiere, senza rete). Oggi è un vicolo cieco.
2. **Annulla al posto delle conferme, e messaggi che restano 6 s** – un servizio centrale tocca 100 punti dell'app in un colpo: meno interruzioni, meno errori, conformità WCAG 2.2.1.
3. **Un solo modello di elenco con dettaglio laterale** – toglie l'«apri-chiudi» delle modali nelle pagine più usate dall'ufficio, sistema l'accessibilità delle tabelle e dà a ogni dettaglio un indirizzo condivisibile.
