# Modulo Preventivo costi (console di piattaforma)

> Stato: implementato ([ADR 0041](../decisioni/0041-preventivo-costi-console.md)). Voce **1.11** di [roadmap.md](../roadmap.md).
> Riguarda solo la console `/console`: le aziende clienti non la vedono mai.

**Scopo.** Sapere quanto costa far funzionare Civil Beefy e quale quota mensile per azienda serve per coprirlo.

- **Scenari**: server con Docker o Kubernetes; database in Docker o gestito. La pagina confronta le quattro combinazioni.
- **Ipotesi**: aziende, utenti, GB di allegati, e-mail, richieste AI (testo, voce, foto e documenti), messaggi WhatsApp.
- **Risultato**: costo al mese, all'anno e per azienda; ripartizione per categoria; tabella delle voci con prezzo modificabile.
- **Non si salva nulla**: «Ripristina» riporta i valori di partenza. I prezzi sono stime con data di verifica.

Distinzione con «Costi»: il preventivo è ciò che prevediamo di spendere, «Costi» è ciò che abbiamo speso.
