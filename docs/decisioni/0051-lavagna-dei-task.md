# ADR 0051 — Lavagna dei task per sessioni parallele

- Stato: accettata
- Data: 2026-12-11

## Contesto

Due utenti lavorano con sessioni Claude separate (container diversi, nessuna memoria comune). La roadmap
dice *cosa* fare, ma non *chi sta facendo cosa*: con l'hook `SessionStart` entrambe sceglievano la prima
voce non completata. In più il «prossimo numero Flyway libero» è lo stesso per entrambi.

## Decisione

- **Una issue GitHub per ogni voce aperta della roadmap**, titolo `[<id>] …`, etichetta `task`. Lo stato operativo sta
  nelle etichette: `in-corso`, `in-revisione`, `claude-jorge`, `claude-toro` (chi), `flyway-V<n>` (numero prenotato). Libero = nessuna delle prime due; fatto = issue chiusa.
- **La roadmap resta la fonte di verità** per pianificazione e stato finale (⬜/🟨/✅), aggiornato nella PR che completa la voce. `in-corso` non si scrive nella
  roadmap: eviterebbe i conflitti di merge ma sarebbe visibile solo dopo il merge su `main`.
- **Blocco atomico**: chi prende un task scrive un commento `<!-- claim -->`; vince il commento con l'id più basso dopo l'ultimo `<!-- rilascio -->`. Non si usa il
  ramo come blocco perché in sessione si può fare push solo sul branch assegnato.
- **Conflitti**: ogni issue dichiara `tocca:` (moduli), `caldi:` (file condivisi: `db-locale.ts`, `ModelliRuolo`, `menu.config`, `app.routes`, realm) e `dipende:`.
  Stesso modulo o dipendenza con un task in corso = conflitto (si sceglie altro); zone calde comuni = avviso.
- **Numeri prenotati**: `prendi --migrazione` e `prendi --adr` riservano il prossimo numero Flyway e il prossimo numero di ADR con le etichette
  `flyway-V<n>` e `adr-<nnnn>` (massimo tra cartella, `origin/main` e prenotazioni; in caso di scontro vince la issue con il numero più basso).
  Senza, due sessioni scelgono lo stesso numero: è successo con gli ADR 0048-0050.
- **Un solo task in corso per utente**; l'utente si riconosce da `CLAUDE_UTENTE` (non servono account GitHub diversi).
- Strumento: `.github/scripts/task.sh` (solo `gh api` REST); skill `/coordina`; l'hook `SessionStart` stampa la lavagna in 3-4 righe.

## Conseguenze

- Le voci nuove della roadmap diventano issue con `task.sh semina` (idempotente).
- Un task `in-corso` senza attività da giorni è «stantio»: lo sblocca l'utente con `task.sh rilascia`.
- Se GitHub non risponde l'hook ripiega sulla prima voce di roadmap.
