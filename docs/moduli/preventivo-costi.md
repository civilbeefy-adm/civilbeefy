# Modulo Preventivo costi (console di piattaforma)

> Stato: implementato ([ADR 0041](../decisioni/0041-preventivo-costi-console.md)). Voce **1.11** di [roadmap.md](../roadmap.md).
> Riguarda solo la console `/console`: le aziende clienti non la vedono mai.

**Scopo.** Sapere quanto costa far funzionare Civil Beefy e quale quota mensile per azienda serve per coprirlo.

- **Scenari**: server con Docker o Kubernetes; database in Docker o gestito. La pagina confronta le quattro combinazioni.
- **Ipotesi**: aziende, utenti, GB di allegati, e-mail, richieste AI (testo, voce, foto e documenti), messaggi WhatsApp.
- **Risultato**: costo al mese, all'anno e per azienda; ripartizione per categoria; tabella delle voci con prezzo modificabile.
- **Calcolo**: importi in euro, IVA esclusa; le voci annuali si dividono per dodici; al subtotale si aggiunge il 10% di imprevisti; il costo per azienda è zero se le aziende sono zero.
- **Non si salva nulla**: «Ripristina» riporta ipotesi e prezzi ai valori di partenza. I prezzi sono stime con data di verifica.
- **Dove sta**: rotta `/console/preventivo`, voce «Preventivo» del menu dopo «Costi». Solo frontend (`apps/web/src/app/features/console/preventivo-costi.ts`, `preventivo-costi.page.ts`): catalogo e calcolo girano nel browser, senza API, tabelle né migrazioni. Test in `preventivo-costi.spec.ts`.

Distinzione con «Costi»: il preventivo è ciò che prevediamo di spendere, «Costi» è ciò che abbiamo speso.
