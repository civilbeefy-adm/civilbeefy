---
name: coordina
description: Sceglie e prende un task libero dalla lavagna (issue GitHub) senza sovrapporsi all'altra sessione Claude, e lo segue fino alla chiusura. Da usare all'inizio di ogni sessione di lavoro e quando un task è finito, in revisione o abbandonato.
---

# /coordina — lavagna dei task (ADR 0051)

Due sessioni Claude lavorano su **task diversi**. Lo stato sta nelle issue GitHub (etichette `in-corso`,
`in-revisione`, `claude-jorge`/`claude-toro`); lo strumento è `.github/scripts/task.sh` (solo `gh api`).
Richiede la variabile d'ambiente `CLAUDE_UTENTE` (`claude-jorge`, `claude-toro`…), diversa per ogni utente.

## All'inizio

1. `.github/scripts/task.sh stato`: task in corso e di chi, task liberi che **non confliggono**, numeri Flyway prenotati.
2. Se l'utente ha già indicato il task, usa quello; altrimenti proponi il primo libero compatibile (preferisci ⬜ a 🟨 e le voci già confermate in `docs/moduli/`).
3. `.github/scripts/task.sh prendi <id>` (aggiungi `--migrazione` se serve una migrazione e `--adr` se scrivi un ADR: prenotano il numero V<n> e il numero dell'ADR; usa quelli e non il «prossimo libero» dell'hook o della cartella, che è lo stesso per entrambe le sessioni).
   - `CONFLITTO`: stesso modulo o dipendenza con un task in corso → scegline un altro (`--forza` solo se l'utente lo chiede).
   - `AVVISO`: zone condivise (`caldi:`, es. `db-locale.ts`, `ModelliRuolo`, `menu.config`) → vai avanti, ma tocca quei file per ultimi e fai `git fetch` + merge di `origin/main` prima del push.
   - Un solo task in corso per utente: «una sessione, una storia».
4. Se il campo `tocca:` della issue è vuoto o incompleto, compilalo (modifica il corpo della issue con `gh api -X PATCH`): moduli, `caldi:`, `dipende:`.

## Durante

- Lavora sul task con il ricettario di `CLAUDE.md`; non toccare moduli di altri task in corso.
- Ogni commit sul branch di sessione. Nessun push su altri branch.

## Alla fine

- Prima della PR: documentazione allineata (`doc-allineatore` se la voce cambia moduli, tabelle o produzione; altrimenti la riga giusta a mano) e `controlla-doc.sh` senza errori; poi la revisione.
- PR aperta (solo se l'utente la chiede): `task.sh revisione <id> <numero PR>`. Nella descrizione della PR scrivi `Closes #<n>` (il numero della issue, lo stampa `prendi`): il merge la chiude.
- Stato ✅ della voce in `docs/roadmap.md` nella stessa PR.
- Task lasciato a metà o abbandonato: `task.sh rilascia <id>`, con una nota nella issue su cosa resta.
- Finito senza PR: `task.sh chiudi <id>`.

## Regole

- Mai prendere un task già `in-corso`/`in-revisione`, nemmeno se sembra fermo: segnalalo all'utente (nessun commit da giorni = task stantio, decide l'utente).
- Mai chiudere o rilasciare task di un altro utente.
- Se GitHub non risponde, lavora come prima (prima voce aperta della roadmap) e dillo all'utente.
