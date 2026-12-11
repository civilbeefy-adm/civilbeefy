# ADR 0054 — Documentazione: ripartenza pulita

- Stato: accettata
- Data: 2026-12-11

## Contesto

La documentazione era cresciuta senza una guida: un `README.md` da 437 righe che ripeteva `CLAUDE.md`, l'architettura e le guide; informazioni
ormai false («base senza entità di dominio» con il dominio già nel codice); `database.md` fermo alle prime migrazioni; stati delle schede
incoerenti con la roadmap; due ADR con lo stesso numero. Un collega che apriva `docs/` non capiva da dove cominciare.

## Decisione

- **`docs/README.md`** è l'indice: cosa c'è (prodotto, tecnica, operare), dove sono i task, cosa aggiornare quando si cambia qualcosa, come si lavora.
- **`README.md`** della radice resta breve (cos'è, da dove cominciare, struttura, comandi essenziali); il resto è stato spostato, non cancellato:
  mappa dei moduli → [mappa-moduli.md](../mappa-moduli.md); build, test, aspetto, notifiche, CI → [sviluppo.md](../sviluppo.md); avvio e database → `avvio-locale.md`.
- **Percorsi invariati** per `roadmap.md`, `moduli/` e `decisioni/`: sono citati dal codice e dai commenti delle migrazioni già applicate
  (il cui testo non si modifica: cambierebbe il checksum di Flyway). L'organizzazione in aree (prodotto, tecnica, operare) è logica, nell'indice.
- `accesso-console.md` è confluito in `console-piattaforma.md`. `deploy-vps.md` (guida passo passo) e `deploy-cloud.md` (riferimento) sono poi stati
  uniti in `deploy-cloud.md` (voce 0.6): installazione ai passi 0–8, gestione dal 9.
- **Indice degli ADR** generato (`.github/scripts/indice-adr.sh`) e controllato in CI: non si modifica a mano.

## Conseguenze

- Una regola o una guida nuova va nel file della sua area, non nel `README.md`.
- Resta da fare: controllo automatico che segnala i documenti da aggiornare e un agente che li allinea a fine pull request (voce 0.5 della roadmap).
- L'ADR 0030 non ha la riga di stato; otto ADR sono ancora «proposta»: da decidere o chiudere.
- **Controllo dell'allineamento** (`.github/scripts/controlla-doc.sh`, voce 0.6): errori per link relativi rotti e per tabelle delle migrazioni non nominate in `docs/database.md`; avvisi se una PR tocca migrazioni o workflow senza toccare il documento corrispondente. Gira in CI insieme a `controlla-regole.sh`.
