# Roadmap di Civil Beefy

Questo file è la **fonte di verità** del lavoro da fare: non va tenuto in chat né in una issue. Una
pull request = una voce di questa tabella. Se una voce non sta in una sessione di lavoro, va spezzata
qui prima di cominciare.

Il repository contiene la **base** del prodotto, senza entità di dominio. Le voci qui sotto sono il
punto di partenza: messa in funzione della base e, poi, le entità di dominio del verticale scelto,
una per pull request, secondo il ricettario di [CLAUDE.md](../CLAUDE.md).

## Come avviare una sessione di lavoro

1. Una **sessione nuova per ogni pull request**; non si riusa quella di una PR già unita.
2. Prompt di partenza con il numero della voce e i percorsi, non «trova dove sta»:

   > PR 1.1 della roadmap. Segui il ricettario in CLAUDE.md.
   > File: nuovo modulo in `apps/api/src/main/java/it/civilbeefy/api/`, nuova migrazione,
   > `apps/web/src/app/features/`.

3. Sulle voci grandi: **prima il piano**, poi il codice.
4. Chiusura: `/code-review` (livello `medium`; `high` o più solo su RLS nuova, permessi, allegati,
   fatturazione e pagamenti), poi `/simplify`; `/security-review` sulle voci marcate 🔐.
5. Aggiorna lo **stato** della voce in questo file nella stessa PR.

## Legenda

Stato: ⬜ da fare · 🟨 in corso · ✅ fatto · ⏸️ in attesa di una decisione esterna · ➡️ superata da
un'altra voce (non va più fatta come scritto qui, vedi testo della riga).

🔐 = passa da `/security-review` (RLS nuova, allegati, documenti finanziari, dati riservati del
personale, integrazione con posta esterna). La colonna *Migr.* è il numero Flyway **previsto**:
è un promemoria contro le collisioni, non una prenotazione; il numero reale è il prossimo libero
segnalato dall'hook `SessionStart` al momento di aprire la PR ([ADR 0013](decisioni/0013-numerazione-migrazioni.md)).

---

## Fase 0 — Messa in funzione della base

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 0.1 | Configurare GitHub: secret e variabili dell'environment `production`, protezione di `main`, prima esecuzione verde di CI api, web, desktop e workflow | — | ⬜ |
| 0.2 | Preparare il server con il workflow *Prepara server* e fare il primo *Deploy* ([docs/deploy-vps.md](deploy-vps.md)) | — | ⬜ |
| 0.3 | ESLint e Prettier nella CI web, budget sulla dimensione del bundle | — | ⬜ |
| 0.4 | Creare il realm di produzione, il primo tenant e la prima licenza dalla console di piattaforma ([docs/console-piattaforma.md](console-piattaforma.md)) | — | ⬜ |

## Fase 1 — Dominio

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 1.1 | Scegliere il verticale e scriverlo in un ADR; definire le entità e i ruoli | — | ⬜ |
| 1.2 | Prima entità di dominio, seguendo il ricettario di CLAUDE.md (migrazione con `add_sync_columns` ed `enable_tenant_rls`, backend, frontend, offline, test di isolamento tra tenant) 🔐 | V2 | ⬜ |
