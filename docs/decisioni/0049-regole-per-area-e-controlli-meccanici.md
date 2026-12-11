# ADR 0049 — Regole per area e controlli meccanici

- Stato: accettata
- Data: 2026-12-11

## Contesto

`CLAUDE.md` (20 KB, 183 righe) si caricava per intero a ogni sessione, anche per un lavoro che toccava una sola area.
Parte delle regole è inoltre meccanica (una tabella senza RLS, un colore fisso) e un modello non serve per trovarla.

## Decisione

- **Regole per area** in `.claude/rules/*.md` con `paths:` (db, api, api-test, web, keycloak, infra, desktop-android): si caricano
  quando Claude legge o modifica file che corrispondono. In `CLAUDE.md` restano stack, mappa, comandi, efficienza e le regole valide sempre
  (circa 10 KB). Il contenuto è stato spostato, non riscritto.
- **`.github/scripts/controlla-regole.sh`**: grep sulle righe aggiunte rispetto a `origin/main` (tabelle senza `enable_tenant_rls`/`add_sync_columns`,
  `type="date"`, colori fissi, risorse esterne, `version()` Dexie modificate, segreti, `.env`; avvisi su archivi nel browser, scritture dirette,
  controller senza `@PreAuthorize`, roadmap non toccata). Eccezioni: `regole: ok` sulla riga, `-- regole: senza-rls|senza-sync` nella migrazione.
  Gira in CI (`ci-regole.yml`) e a mano prima di chiudere la PR.
- La revisione con modello (`/code-review`, un agente revisore) si occupa solo del giudizio, non di ciò che un grep trova.

## Conseguenze

- Una regola nuova va nel file dell'area, non in `CLAUDE.md`, salvo che valga ovunque.
- Dopo una compattazione del contesto le regole per area si ricaricano alla prossima lettura di un file corrispondente.
- I controlli sono euristici: un falso positivo si silenzia con l'eccezione sulla riga, un falso negativo resta alla revisione.
