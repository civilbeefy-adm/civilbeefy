# ADR 0034 — Errori dell'API nella console: tabella tecnica con worker dedicato

- **Stato**: accettata
- **Data**: 2026-12-03

## Contesto
La voce 1.6 ([modulo](../moduli/errori.md)) mostra agli amministratori della piattaforma gli avvisi e gli
errori dell'API, senza collegarsi al server. I log JSON su stdout restano ([ADR 0022](0022-osservabilita.md)).
Le righe non appartengono a un'azienda: `tenant_id` serve solo a filtrare.

## Decisione
1. **Tabella `platform_errors`** (migrazione V6), una riga per occorrenza, con RLS forzata e **nessuna policy
   per le aziende**. Tre policy per comando: `SELECT` con `app.worker` in (`platform-admin`, `error-log`),
   `INSERT` e `DELETE` solo con `error-log`. La console legge come `platform-admin` (mai scrive); l'appender e la
   pulizia usano il worker dedicato `error-log`, che può leggere perché una `DELETE` con `WHERE` richiede anche la
   `SELECT`. Deroga come in [ADR 0033](0033-storico-economico-senza-chiavi-esterne.md): `tenant_id` senza chiave
   esterna, le righe di un'azienda eliminata scadono con la conservazione.
2. **Raccolta senza bloccare le richieste**: `RegistroErroriAppender` (Logback, `osservabilita/`) mette `WARN` ed
   `ERROR` in una coda limitata (1000); `ScrittoreErrori` la svuota ogni 2 secondi con una scrittura a lotti.
   Coda piena o più di 20 righe al minuto per la stessa impronta: l'evento si scarta e si conta (riepilogo in
   un log `INFO`). Gli errori della raccolta (logger del package e thread che sta scrivendo) non si raccolgono.
3. **Privacy per costruzione**: si salva il modello del log (con `{}`), mai i valori dei parametri; dello stack
   trace solo classi, metodi e righe (massimo 25 righe per eccezione, 8000 caratteri), mai i messaggi delle
   eccezioni; email e token nel testo del log sono mascherati.
4. **Eccezioni non gestite**: le registra `ContestoLogRichiestaFilter` prima di togliere `request_id` e
   `tenant_id` dal contesto, e le rilancia. L'appender non registra due volte la stessa eccezione (il log di
   Tomcat arriva dopo, a contesto già tolto). Il filtro è anche nella catena `/api/platform/**`.
5. **Conservazione**: 30 giorni, cancellazione giornaliera (03:20) idempotente.
6. **Moduli**: raccolta, scrittura e pulizia in `osservabilita/` (trasversale); lettura (`RegistroErroriService`,
   `RegistroErroriController`, solo `platform:admin`, nessuna scrittura in `platform_audit`) nel modulo
   `registroerrori/`, livello orchestrazione.

## Conseguenze
- Se il database non risponde gli errori non vengono registrati: restano i log del server, da cercare con
  `request_id`.
- Un'impronta cambia se cambia il testo del log o il primo punto del nostro codice nello stack: è voluto.
- Loki e Grafana si potranno aggiungere senza cambiare il modulo.
