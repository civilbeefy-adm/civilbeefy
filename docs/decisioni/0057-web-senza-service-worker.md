# ADR 0057 — Il web non è più una PWA offline: l'offline resta alle app

- **Stato**: accettata (voce 2.13 della roadmap)
- **Data**: 2026-12-12

## Contesto
Il web nasceva come PWA: un service worker Angular teneva l'app in cache per farla aprire anche senza rete. Il costo è
che una versione nuova si scarica in background e compare solo al caricamento dopo: chi riapre la pagina vede ancora la
vecchia (serve Ctrl+Maiusc+R). Il prodotto prevede l'uso offline solo nelle app Desktop e Android
([ADR 0004](0004-app-desktop.md), [ADR 0011](0011-app-android.md)), che hanno i file sul dispositivo e non usano il
service worker. Da browser si deve vedere sempre l'ultima versione, senza chiedere nulla all'utente.

## Decisione
1. **Nessun service worker nel web.** Tolti `provideServiceWorker`, `ngsw-config.json`, l'opzione `serviceWorker` della
   build e la dipendenza `@angular/service-worker`.
2. **Service worker di sola rimozione** in `public/ngsw-worker.js` (copia del `safety-worker.js` di Angular). I browser
   che hanno ancora il vecchio service worker lo trovano allo stesso indirizzo, si annullano e svuotano le cache
   `ngsw:`; dal caricamento dopo l'app arriva dal server. Il file resta finché possono esistere quei browser.
3. **Cache HTTP**: nginx serve `index.html`, `ngsw-worker.js` e `manifest.webmanifest` con `Cache-Control: no-cache`; i
   file con l'impronta nel nome restano in cache del browser, perché cambiano nome a ogni build.
4. **Dati locali invariati**: Dexie e outbox restano. In browser le scritture in coda partono finché la pagina è aperta;
   senza rete, a pagina chiusa, l'app non si apre più. L'offline vero è delle app.
5. Il `manifest.webmanifest` resta (icone e aggiunta alla schermata Home), ma il web non è più «installabile offline».

## Conseguenze
- Ogni caricamento da browser prende l'ultima versione: nessun avviso «nuova versione» e nessun ricaricamento forzato.
- Il browser non si apre senza rete; chi lavora in cantiere senza copertura usa l'app Android o Desktop.
- Supera la scelta «PWA per il web» di [ADR 0001](0001-stack.md) e dell'architettura; `CLAUDE.md`, README, architettura
  e privacy sono allineati.
