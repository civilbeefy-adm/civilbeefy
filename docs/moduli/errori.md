# Modulo Errori (console di piattaforma)

> Stato: confermato e implementato ([ADR 0034](../decisioni/0034-errori-console-piattaforma.md)). Voce **1.6** di [roadmap.md](../roadmap.md).
> Riguarda solo la console `/console` (ADR 0010): le aziende clienti **non la vedono mai**.

**Scopo.** Gli amministratori della piattaforma vedono nella console avvisi ed errori dell'API, con
azienda, momento e identificativo della richiesta, senza collegarsi al server.

## Entità e campi
Una tabella tecnica, `platform_errors` (migrazione `V6__errori.sql`), una riga per occorrenza:

| Colonna | Contenuto |
|---------|-----------|
| `id` | UUID v7, generato dal server |
| `occurred_at` | ora dell'evento |
| `level` | `WARN` o `ERROR` |
| `logger` | classe che ha scritto il log |
| `message_template` | testo del log **senza i valori** (il modello con `{}`), massimo 500 caratteri |
| `exception_class` | tipo dell'eccezione, se c'è |
| `stack_trace` | solo classi, metodi e righe, causa compresa, **senza i messaggi delle eccezioni**; al massimo 10 cause, 25 righe per causa e 8000 caratteri |
| `fingerprint` | impronta per raggruppare errori uguali (logger, modello, eccezione, primo punto nel nostro codice) |
| `tenant_id` | facoltativo, **senza chiave esterna** (come in ADR 0033) |
| `request_id` | facoltativo, massimo 64 caratteri |

- RLS attiva: nessuna policy per le aziende. Lettura solo con `app.worker = 'platform-admin'`;
  inserimento e pulizia con un worker dedicato (`error-log`, che può anche leggere), come da ADR 0034.
- Indici su `occurred_at`, `(fingerprint, occurred_at)`, `(tenant_id, occurred_at)` e `request_id`.

## Raccolta
- Un appender Logback (`RegistroErroriAppender` in `osservabilita/`) prende `WARN` ed `ERROR` e `ScrittoreErrori` li scrive nel database in modo asincrono (ogni 2 secondi di default).
- Coda limitata: se è piena l'evento si scarta (e si conta), la richiesta non si blocca mai.
- Tetto di 20 righe al minuto per la stessa impronta, per non riempire il disco durante un guasto.
- Gli errori della raccolta stessa non vengono raccolti (nessun ciclo).
- Le eccezioni non gestite vanno registrate **prima** che `ContestoLogRichiestaFilter` tolga
  `request_id` e `tenant_id` dal contesto, e una volta sola.
- `X-Request-Id` in arrivo si accetta solo se corto e con caratteri ammessi; altrimenti se ne genera
  uno nuovo.
- I log JSON su stdout restano come oggi (ADR 0022).

## Privacy
Non si salvano corpi delle richieste, intestazioni, token, password, valori dei parametri di log né
messaggi delle eccezioni (possono contenere dati personali, ad esempio nelle violazioni di vincoli).
Email e token eventualmente scritti nel testo del log vengono mascherati. Il dettaglio completo resta
solo nei log del server, da cercare con `request_id`.

## Conservazione
30 giorni, poi cancellazione automatica con un processo giornaliero (`ScrittoreErrori.pulisci`, ogni notte alle 03:20 di default). Le righe di un'azienda eliminata
definitivamente scadono allo stesso modo.

## Ruoli e permessi
`platform:admin` (ruolo `platform-admin`, OTP obbligatoria). Nessun permesso nuovo, nessuna
funzionalità di piano. Un token di un dipendente verso `/api/platform/**` è rifiutato (401).
La pagina è di sola lettura: nessuna scrittura in `platform_audit`.

## Schermate
Rotte `/console/errori` e `/console/errori/:fingerprint`; API di sola lettura `GET /api/platform/errors` e `GET /api/platform/errors/{fingerprint}` (filtri `from`, `to`, `level`, `tenantId`, `requestId`).
- **Errori** (voce di menu della console): errori raggruppati per impronta, con livello, testo,
  conteggio, aziende coinvolte, prima e ultima occorrenza. Filtri per periodo, livello, azienda e
  `request_id`; paginazione secondo ADR 0014.
- **Dettaglio di un gruppo:** elenco delle occorrenze (ora, azienda, `request_id`) e stack trace.

## Offline
Nessuno: la console lavora solo online (`ConsoleApiService`).

## Fuori scopo (per ora)
Log di Keycloak, Caddy, PostgreSQL e nginx; errori del frontend e delle app; livelli `INFO` e
`DEBUG`; CPU, memoria, disco e metriche; avvisi via email sui singoli errori; stato «risolto»;
esportazione. Grafana e Loki si potranno aggiungere in seguito senza cambiare questo modulo.

## Note e dipendenze
Dipende da ADR 0010 (console) e ADR 0022 (log strutturati). Voce 🔐: `/security-review`; RLS su una
tabella nuova, quindi `/code-review` `high`. Se il database non risponde gli errori non vengono
registrati: restano i log del server.

## Fatto quando
Migrazione con RLS; backend con test di integrazione (un'azienda riceve 401/403 e non legge la
tabella; nessun valore di parametro o messaggio di eccezione salvato; eccezione non gestita con
`request_id` e `tenant_id`; pulizia dopo 30 giorni ripetibile); schermate della console con test;
ADR, `docs/console-piattaforma.md`, `docs/database.md`, `docs/privacy-gdpr.md`, `docs/architettura.md`
e README.
