# Modulo Condizioni economiche e pagamenti (console di piattaforma)

> Stato: **confermato dal titolare** (2026-12-03). Voce **1.5**, in tre PR: **1.5a** dati e API (migrazione V5), **1.5b** processo giornaliero, sospensione automatica ed email, **1.5c** schermate. Avanzamento: **1.5a fatta** (V5, `economia/`, `EconomiaController` in `piattaforma/`), **1.5b fatta** (V29, `ProcessoEconomiaGiornaliero` in `piattaforma/`, ogni giorno alle 6:15 ora di Roma, [ADR 0058](../decisioni/0058-processo-giornaliero-pagamenti.md)), **1.5c fatta** (scheda **Economia** in `economia-tenant.component.ts`, pagina **Pagamenti** in `pagamenti.page.ts`, `GET /api/platform/economics/dues` e `overdueDays` nell'elenco aziende). Voce **1.5** di [roadmap.md](../roadmap.md). Riguarda solo la console `/console` (ADR 0010): a quanto è stato venduto il prodotto a un'azienda cliente, con quale quota mensile, e come vanno i pagamenti. Le aziende **non lo vedono mai**, nemmeno indirettamente.

**Scopo.** I due amministratori della piattaforma registrano per ogni azienda cliente le condizioni
economiche (prezzo di vendita, tariffa per utente, sconti, mesi gratuiti), seguono l'andamento dei
pagamenti e producono i dati che il modulo dashboard leggerà: ricavi attesi e incassati per azienda e
per mese, ritardi, clienti attivi. I **costi** dell'attività (server, servizi, AI…) sono oggetto del
modulo dashboard, non di questo.

## Decisioni del titolare

| Tema | Decisione |
|------|-----------|
| Modello di prezzo | **Per utente**: tariffa mensile × utenti acquistati (`licenses.max_users`) |
| Prezzo di vendita e quota mensile | **Due dati distinti**: il prezzo di vendita (una tantum, facoltativo) e la tariffa mensile per utente |
| IVA | Importi **netti** + aliquota (il lordo si calcola) |
| Sconti | **Mesi gratuiti** iniziali + **sconto percentuale** |
| Scadenziario | **Generato dal sistema** ogni mese dalla condizione vigente; correggibile a mano |
| Avvisi | **Indicatori in console ed email** ai due amministratori: un riepilogo giornaliero, solo se c'è qualcosa da dire |
| Ritardo e stato «sospesa» | **Sospensione automatica** dopo **30 giorni** di ritardo (soglia per azienda, preavviso di 7 giorni) |
| Riattivazione | **Manuale**: la console la propone, la decide l'amministratore |
| Incassi | **Più incassi per scadenza**; lo stato dipende dalla somma; un eccesso è rifiutato |
| Ciclo di vita | I dati economici si **conservano anche dopo l'eliminazione definitiva** dell'azienda (storico contabile) |

## Dove stanno i dati
- Nel database principale, in tabelle nuove con Row Level Security riservata alla piattaforma
  (`app.worker = 'platform-admin'`, come `tenants`, `licenses`, `tenant_profiles`): **nessuna policy
  per le aziende**.
- **Chiavi esterne**: poiché i dati sopravvivono all'eliminazione dell'azienda, le tabelle di questo
  modulo **non hanno chiave esterna verso `tenants`** (come `tenant_deletions`): `tenant_id` è un
  UUID senza vincolo, e l'integrità è garantita dal servizio. È l'unica deroga alla regola «chiavi
  esterne solo verso `tenants`»; va scritta in un ADR (vedi sotto).
- Importi `NUMERIC(12,2)`, valuta euro. Registrazioni **manuali**: nessuna emissione di fatture, nessuna
  integrazione con banche o fatturazione elettronica; il numero di fattura è un semplice riferimento.
- Solo online (`ConsoleApiService`); la lettura per la dashboard sta sotto `/api/platform/**`.

## Entità e campi (proposta)
- **Condizione economica** (`tenant_pricing`): una riga per periodo di validità. `id` (UUID v7),
  `tenant_id`, `valid_from` (decorrenza), `sale_price` (prezzo di vendita una tantum, facoltativo),
  `unit_fee` (tariffa mensile per utente, netta), `vat_rate` (aliquota, default 22), `discount_percent`
  (0–100), `free_months` (mesi gratuiti dalla decorrenza), `due_day` (giorno del mese di scadenza,
  1–28), `notes`, `created_at`, `created_by`, `created_by_name`. Le righe **non si modificano né si
  cancellano**: una variazione di prezzo è una nuova riga con la sua decorrenza (storico).
- **Scadenza** (`tenant_payment_dues`): `id`, `tenant_id`, `period_month` (mese di competenza,
  univoco per azienda), `due_on`, `users_billed` (utenti fatturati, congelati alla generazione),
  `amount_net`, `vat_rate`, `amount_gross`, `status` (`open` | `cancelled`), `notes`, `created_at`,
  `created_by` (sub dell'amministratore, oppure `system` se generata dal sistema), `updated_at`,
  `updated_by`.
- **Incasso** (`tenant_payment_receipts`): `id`, `due_id`, `tenant_id`, `received_on`, `amount`
  (lordo; negativo solo nello storno), `reverses_id` (per lo storno: l'incasso stornato, uno storno al più per incasso), `method` (bonifico, carta, contanti, altro), `invoice_ref` (numero di fattura,
  riferimento testuale), `notes` (obbligatorie nello storno: è il motivo), `created_at`, `created_by`, `created_by_name`. Un incasso sbagliato
  si **annulla** con uno storno (registrazione di segno opposto con motivo), non si cancella.
- **Stato per azienda** (`tenant_billing_state`, una riga per azienda): `tenant_id`,
  `auto_suspend_days` (default 30, vuoto = nessuna sospensione automatica), `auto_suspended_at`,
  `reactivated_at`.
- **Dati dell'azienda eliminata** (`tenant_economic_holders`): `tenant_id`, `name` (ragione sociale),
  `vat_number`, `deleted_at`; scritta nella stessa transazione dell'eliminazione definitiva, così lo
  storico resta leggibile (la riga in `tenants` non c'è più).
- **Stati della scadenza** (calcolati, non memorizzati, per non poter diventare incoerenti):
  *gratuita* (importo 0), *da incassare*, *parziale* (somma incassi < lordo), *incassata*, *in ritardo*
  (`due_on` passata e non incassata del tutto), *annullata* (`status = cancelled`).

## Regole
- **Generazione**: un processo giornaliero di sistema (`ContestoWorker` `platform-admin`, policy sulle sole
  tabelle di questo modulo) crea la scadenza del mese corrente per ogni azienda *attiva* con una
  condizione vigente e non l'ha già: `unit_fee × utenti acquistati × (1 − sconto)`, a 0 nei mesi
  gratuiti. L'importo si congela alla generazione (una variazione di `max_users` non riscrive le
  scadenze passate) ed è correggibile a mano, con registro. Idempotente: la coppia
  `(tenant_id, period_month)` è unica.
- **Mesi gratuiti e decorrenza**: i mesi gratuiti si contano dalla `valid_from` della condizione
  che li prevede. Le aziende sospese o archiviate **non** generano nuove scadenze.
- **Sospensione automatica**: se esiste una scadenza non annullata e non incassata da più di
  `auto_suspend_days` giorni (contati da `max(due_on, reactivated_at)`, così una riattivazione manuale
  non ripristina subito la sospensione), il processo sospende l'azienda: stessa operazione della
  sospensione manuale, scrive in `platform_audit` con autore `sistema` e valorizza `auto_suspended_at`.
  Sette giorni prima parte il preavviso nel riepilogo email. **La riattivazione è sempre manuale**.
  Chi riattiva un'azienda sospesa per pagamento riceve un avviso se resta un arretrato.
- **Importi**: mai negativi (salvo storno); la somma degli incassi non supera il lordo della
  scadenza: un eccesso è rifiutato (si corregge la scadenza o si apre una nota).
- **Registro**: ogni operazione (condizione, scadenza, incasso, storno, sospensione automatica) scrive in
  `platform_audit`: chi, quando, azienda, importo; mai altri dati.
- **Email** (PR 1.5b): un solo riepilogo al giorno agli amministratori della piattaforma, inviato solo se ci sono
  scadenze entro 7 giorni, nuovi ritardi, preavvisi o sospensioni avvenute. Nessuna email se non c'è nulla, se
  `CIVIL_BEEFY_PLATFORM_ALERT_EMAILS` è vuota o se le email sono disattivate (`EMAIL_ENABLED`).
- **Collegamento con la licenza e il contratto**: `licenses.max_users` e il prezzo restano dati
  distinti; la scheda mostra gli utenti acquistati accanto alla tariffa. Se `max_users` cambia
  (voce 1.2) la scheda lo segnala: dal mese successivo cambia la scadenza generata. Il contratto
  (voce 1.3) si consulta dalla sua scheda, senza dipendenza tecnica.

## Ciclo di vita dell'azienda
- **Sospesa / archiviata**: dati economici conservati e consultabili. Per le sospese e archiviate non si
  generano nuove scadenze; gli incassi si possono ancora registrare.
- **Eliminata definitivamente**: i dati economici **restano** (decisione del titolare), insieme a
  `tenant_economic_holders`. Il registro `platform_audit` dell'azienda sparisce con lei
  ([ADR 0031](../decisioni/0031-eliminazione-definitiva-azienda.md)): ogni riga economica porta già
  `created_by`/`created_by_name`. Questo **estende l'ADR 0031** (oltre alla voce minima in
  `tenant_deletions` resta lo storico economico): serve un ADR nuovo che lo dica.

## Dati per la dashboard
Endpoint di sola lettura `GET /api/platform/economics/summary?from=&to=`:
per mese e per azienda **ricavi attesi** (scadenze non annullate) e **incassati** (somma incassi per
mese di incasso), **ritardi** (numero e importo) e **clienti attivi** (aziende `active` con condizione
vigente). Il modulo dashboard lo consuma senza altre query.

## Ruoli e permessi
Tutte le operazioni richiedono `platform:admin` (ruolo `platform-admin`, OTP obbligatoria). Nessun
permesso nuovo, nessuna funzionalità di piano. Un token di un dipendente verso `/api/platform/**`
è rifiutato (401).

## Schermate
- Scheda azienda, nuova scheda **Economia**: condizione vigente e storico, scadenziario con stato,
  *Registra incasso*, *Storna*, riepilogo (incassato, da incassare, in ritardo), soglia di
  sospensione automatica.
- Elenco aziende: indicatore *in ritardo* (con giorni) accanto allo stato.
- Pagina **Pagamenti** della console (tutte le aziende): scadenze e ritardi, filtri per mese e stato.
  Senza mese elenca le scadenze ancora da incassare (`GET /api/platform/economics/dues?month=&state=`);
  incassi e correzioni si fanno dalla scheda Economia dell'azienda.
- Riattivazione di un'azienda sospesa per pagamento con arretrato aperto: la console chiede conferma
  (la decisione resta all'amministratore).

## Offline
Nessuno: la console lavora solo online.

## Fuori scopo (per ora)
Emissione di fatture e fatturazione elettronica; incassi automatici (carta, SEPA, banca); costi
dell'attività e margini (modulo dashboard); pagamenti **visibili all'azienda** o solleciti ai
clienti; più valute; prezzi diversi dal modello per utente (canone fisso, annuale: si aggiungono con
un campo `pricing_model` quando servono); esportazioni contabili.

## Note e dipendenze
Dipende da 1.2 (console, `platform_audit`, stato azienda, `licenses.max_users`, eliminazione
definitiva); non dipende dal contratto (1.3). Ha il numero 1.5 ma va fatto **prima** della dashboard clienti (1.4), che ne legge i dati: l'ordine di lavoro lo decide il titolare. Dati finanziari riservati: voce 🔐, `/security-review` e
livello pieno di `/code-review` (RLS nuova su dati sensibili e pagamenti). Stesso database: entra nel
backup esistente. **Punti tecnici da risolvere nel piano di implementazione**: (1) email ai
**amministratori della piattaforma**: `email_deliveries` e `NotificaService` sono per tenant. **Realizzato in 1.5b** (V29, ADR 0058): tabella dedicata `platform_email_outbox` scodata da `InviatoreEmail`; destinatari dalla variabile `CIVIL_BEEFY_PLATFORM_ALERT_EMAILS` (nessuna lettura del realm `piattaforma`); (2) processo
giornaliero con `ContestoWorker` `platform-admin` e relativa policy RLS (ADR); (3) modifica al flusso
di eliminazione definitiva (`tenant_economic_holders`).

## Fatto quando
Migrazione con RLS riservata alla piattaforma, backend con test di integrazione (un'azienda non legge
le tabelle e riceve 401/403 sugli endpoint; generazione idempotente; mesi gratuiti e sconto; storico
immutabile; incassi multipli, eccesso rifiutato, storno; sospensione automatica e non ripetuta dopo la
riattivazione; azienda eliminata con storico conservato), schermate della console, riepilogo
giornaliero, voci in `docs/console-piattaforma.md`, `docs/database.md`, `docs/privacy-gdpr.md`,
`docs/deploy-cloud.md` (se servono variabili), ADR per le deroghe (chiavi esterne, conservazione
dopo l'eliminazione, processo di sistema, email di piattaforma).
