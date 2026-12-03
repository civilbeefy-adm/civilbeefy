# ADR 0030 — Verticale: imprese edili e di cantiere

## Contesto
Il repository è una base multi-tenant senza dominio (tenant, identità, console, sincronizzazione,
notifiche, allegati, assistente). Serve scegliere il verticale su cui costruire i moduli.

## Decisione
Il prodotto è rivolto a **imprese edili e di cantiere**. I moduli, in ordine di dipendenza, sono:
clienti, fornitori, risorse (personale e mezzi), commesse, assegnazioni, lavorazioni, rapportini,
riepilogo ore, costi di manodopera. Ogni modulo è descritto in `docs/moduli/` e costruito con il
ricettario di `CLAUDE.md`, una pull request per modulo.

## Conseguenze
- La prima entità (clienti) è anche la verifica del ricettario sul codice reale.
- Ore e costi del personale sono dati riservati: permessi separati e `/security-review`.
- Il rapportino è il modulo che deve funzionare offline in cantiere.
- Funzioni fuori dal primo giro: computo metrico, SAL, sicurezza del cantiere, fatturazione.
