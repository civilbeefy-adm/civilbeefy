# ADR 0053 — Agenti di progetto

- Stato: accettata
- Data: 2026-12-11

## Contesto

Un subagente parte da zero: rilegge file e regole, e riporta un riassunto. Moltiplicare i ruoli (un agente per livello o per fase)
costa più di quanto fa risparmiare e frammenta lavori che attraversano db, api e web. Inoltre i subagenti non ne avviano altri:
la gerarchia è piatta, l'orchestratore è la sessione principale.

## Decisione

Pochi agenti, solo dove pagano (`.claude/agents/`):
- `ricercatore-ci` (modello leggero): isola il rumore dei log di CI e restituisce la causa in poche righe;
- `revisore` (sola lettura): sguardo indipendente sulla diff, con modalità sicurezza per le voci 🔐; ciò che un grep trova lo trova
  `controlla-regole.sh` (ADR 0052);
- `analista-progettista`: scheda modulo e domande aperte da validare, poi piano con i contratti per area. Scrive solo `docs/moduli/`;
- `doc-allineatore` (voce 0.7): a fine sviluppo legge la diff e aggiorna solo `docs/` (scheda modulo, `database.md`, mappa, deploy, privacy, stato in roadmap), dopo aver verificato ogni affermazione nel codice; ciò che un grep trova lo trova `controlla-doc.sh`. Non tocca codice, `CLAUDE.md` né ADR accettati.

Lo sviluppo non ha agenti fissi: lo fa la sessione principale con le regole per area; solo sulle voci grandi si lancia un agente generico
per area (api ∥ web) con il piano come prompt. I test si lanciano dalla sessione principale con output su file. Il coordinamento tra
utenti è la lavagna (ADR 0051), non un agente. Commit, push e PR li fa solo la sessione principale.

Limite noto: `revisore` e `ricercatore-ci` hanno `Bash` (servono `git diff` e `gh api`), quindi la sola lettura è garantita da
`disallowedTools` per Write/Edit e dal prompt, non da un filtro sui comandi.

## Conseguenze

- Un agente nuovo si aggiunge solo con una misura di dove si spreca contesto o tempo.
- Gli agenti `impeccable-*` restano per la finitura del design.
