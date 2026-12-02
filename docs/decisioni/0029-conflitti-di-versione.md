# ADR 0029 — Conflitti di versione: `If-Match`, 409 e scelta dell'utente

- **Stato**: accettata
- **Data**: 2026-11-30

## Contesto

Due dispositivi possono modificare lo stesso record mentre sono offline. Con la sola regola
*last-write-wins* (ADR 0018) la seconda scrittura cancella la prima senza che nessuno se ne accorga.
Il blocco ottimistico (`version`) esisteva già, ma `PUT` non lo controllava contro la versione da cui
il client era partito. È la voce 1.5 della roadmap.

## Decisione

1. **`PUT /{id}` accetta `If-Match: "<version>"`** (facoltativo). Se il record sul server ha un'altra
   versione la scrittura **non** avviene: risposta `409` (RFC 9457) con `type =
   urn:civil-beefy:conflitto-versione` e lo stato attuale del server in `current`. Senza header vale
   l'ultima scrittura, così i client già installati non cambiano comportamento.
2. **Reinvio idempotente**: se la versione non coincide ma il contenuto in arrivo è identico a quello
   del server, la scrittura era già stata applicata (risposta persa) e non è un conflitto.
3. **`DELETE` resta senza `If-Match`**: la cancellazione è un'intenzione esplicita e idempotente.
4. **Client**: ogni voce della outbox può avere `baseVersion` (la versione vista dall'utente). Dopo
   un invio riuscito le voci successive sullo stesso record ripartono dalla versione restituita, così
   due modifiche offline di fila non entrano in conflitto tra loro. Un `409` di conflitto non è un
   errore definitivo: la voce resta con `conflict.server`, le altre modifiche dello stesso record
   restano ferme e gli altri record proseguono.
5. **Risoluzione nell'interfaccia**: il pulsante «N da risolvere» nella barra superiore apre l'elenco
   con i soli campi che differiscono. «Tieni la mia» rimanda la modifica dalla versione del server;
   «Usa quella del server» scarta le modifiche locali di quel record e ne tiene la copia del server.
6. **Ordine della outbox**: `createdAt` è strettamente crescente (due voci nello stesso millisecondo
   si invertivano, perché l'UUID v7 non è monotono).

## Perimetro

Il controllo della versione è attivo sulle entità che lo richiedono (nella base nessuna: la prima
entità modificata da più persone lo adotta). Il meccanismo del client è generico: un'altra entità lo adotta leggendo `If-Match` nel suo `PUT`
(`VersioneAttesa.daIfMatch`, `ConflittoVersioneException`) e passando `baseVersion` a `enqueue`.

## Conseguenze

- Un 409 per stato non ammesso (record non più modificabile) resta un errore definitivo distinto.
- Non c'è fusione automatica dei campi: scegliere una versione è semplice e prevedibile.
