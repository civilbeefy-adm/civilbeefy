/**
 * Service worker di sola rimozione (ADR 0057): il web non è più una PWA offline.
 *
 * I browser che hanno installato il vecchio service worker di Angular controllano questo stesso
 * indirizzo (`/ngsw-worker.js`, servito senza cache): trovano questo file, che si annulla e
 * svuota le cache `ngsw:`, e da quel momento ogni caricamento prende l'ultima versione dal server.
 * Copia di `@angular/service-worker/safety-worker.js` (licenza MIT, © Google LLC).
 * Non va cancellato finché possono esistere browser con il vecchio service worker.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
  event.waitUntil(self.registration.unregister());
  event.waitUntil(
    caches
      .keys()
      .then((nomi) =>
        Promise.all(nomi.filter((nome) => /^ngsw:/.test(nome)).map((nome) => caches.delete(nome))),
      ),
  );
});
