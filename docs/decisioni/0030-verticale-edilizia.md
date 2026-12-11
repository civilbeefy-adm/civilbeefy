# ADR 0030 — Verticale: imprese edili e di cantiere

- **Stato**: accettata (verticale in uso: le voci di Fase 1 della roadmap sono costruite su questa scelta)

## Contesto
Il repository è una base multi-tenant senza dominio (tenant, identità, console, sincronizzazione,
notifiche, allegati, assistente). Serve scegliere il verticale su cui costruire le funzionalità.

## Decisione
Il prodotto è rivolto a **imprese edili e di cantiere**. Le funzionalità non sono fissate in
anticipo: si definiscono una alla volta con il titolare del prodotto, ognuna con un file in
`docs/moduli/` confermato prima del codice e implementata con il ricettario di `CLAUDE.md`, una
pull request per funzionalità.

## Conseguenze
- La roadmap elenca solo ciò che è stato definito e confermato.
- La prima funzionalità serve anche a verificare il ricettario sul codice reale.
