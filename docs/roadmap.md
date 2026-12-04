# Roadmap di Civil Beefy

Questo file è la **fonte di verità** del lavoro da fare. Una pull request = una voce di questa
tabella = una sessione. Ogni modulo ha un file piccolo in [moduli/](moduli/) (scopo, entità,
permessi, schermate, offline, fuori scopo): si conferma **prima** di scrivere il codice, e si
aggiorna nella stessa PR se le scelte cambiano. Modello: [moduli/_modello.md](moduli/_modello.md).

Se una voce non sta in una sessione di lavoro, va spezzata qui prima di cominciare.

## Come avviare una sessione di lavoro

1. Una **sessione nuova per ogni pull request**.
2. Prompt di partenza con il numero della voce, ad esempio: «Voce 1.2 della roadmap, modulo
   `docs/moduli/clienti.md`. Segui il ricettario in CLAUDE.md.»
3. Sulle voci grandi: **prima il piano**, poi il codice.
4. Chiusura: `/code-review` (livello `medium`; `high` solo su RLS nuova, allegati, fatturazione e
   pagamenti), poi `/simplify`; `/security-review` sulle voci marcate 🔐.
5. Aggiorna lo **stato** della voce in questo file nella stessa PR.

## Legenda

Stato: ⬜ da fare · 🟨 in corso · ✅ fatto · ⏸️ in attesa di una decisione esterna.

🔐 = passa da `/security-review`. La colonna *Migr.* è il numero Flyway **previsto**, un promemoria:
il numero reale è il prossimo libero segnalato dall'hook `SessionStart`
([ADR 0013](decisioni/0013-numerazione-migrazioni.md)).

---

## Fase 0 — Base in produzione

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 0.1 | Environment `production`, server preparato e primo Deploy verde ([deploy-cloud.md](deploy-cloud.md)) | — | ✅ |
| 0.2 | Installazione pulita e accesso alla console ([accesso-console.md](accesso-console.md)) | — | ✅ |
| 0.3 | Primo tenant e prima licenza dalla console di piattaforma; privilegi di `civil_beefy_app` ([database.md](database.md)) | — | ⬜ |
| 0.4 | ESLint e Prettier nella CI web, budget sulla dimensione del bundle | — | ⬜ |

## Fase 1 — Funzionalità dell'applicativo (verticale: imprese edili e di cantiere)

Scelta del verticale: [ADR 0030](decisioni/0030-verticale-edilizia.md). L'applicazione parte vuota:
le funzionalità si definiscono qui, una alla volta. Per ognuna si scrive prima un file in
[moduli/](moduli/) dal [modello](moduli/_modello.md), si conferma, e solo dopo si apre la PR.

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 1.1 | Scegliere il verticale e scriverlo in un ADR ([ADR 0030](decisioni/0030-verticale-edilizia.md)) | — | ✅ |
| 1.2 | [Anagrafica azienda](moduli/anagrafica-azienda.md) 🔐 | V2 | ✅ |
| 1.3 | [Contratto](moduli/contratto.md) 🔐 (console: contratto firmato per azienda, bucket S3 dedicato) | V3 | ✅ |
| 1.4 | [Dashboard clienti](moduli/dashboard-clienti.md) 🔐 (console: clienti, ricavi, costi inseriti a mano, margine) | V4 | 🟨 |
| 1.5 | [Condizioni economiche](moduli/condizioni-economiche.md) 🔐 (console: prezzo, quota mensile e pagamenti per azienda, solo per i due amministratori). In tre PR: **1.5a** dati e API, 1.5b processo giornaliero/sospensione/email, 1.5c schermate | V5 | 🟨 |
| 1.6 | [Errori](moduli/errori.md) 🔐 (console: avvisi ed errori dell'API raccolti da Logback, raggruppati per impronta, conservati 30 giorni) | V6 | ✅ |
| 1.7 | Navigazione a menu e sottomenu (frontend): definizione unica `core/layout/menu.config.ts`, tre varianti da confrontare (A fisarmonica, B barra con tendine, C icone con pannello), voci senza modulo come pagina «In arrivo», permessi `management:view`, `site:coordinate`, `site:work`, `site:view`, `site:team`, `roles:manage`. Resta da scegliere la variante e togliere le altre due con la pulsantiera | — | 🟨 |
