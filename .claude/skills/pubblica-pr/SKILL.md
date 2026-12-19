---
name: pubblica-pr
description: Pubblica il lavoro di un task dopo /coordina: push del branch di sessione, apertura della pull request su GitHub, attesa della CI e merge se è verde. Se la CI è rossa rimanda a /coordina per le correzioni e, quando sono pronte, rifà commit e push richiamando questa skill. Da usare sempre subito dopo che /coordina ha chiuso il lavoro del task, e ogni volta che l'utente dice di pubblicare, aprire la PR, fare il push, mergiare se la CI è verde, o di riprendere dopo le fix della CI.
---

# pubblica-pr — dal branch alla merge (dopo /coordina)

Questa skill è la coda di `/coordina`: prende il lavoro di un task già chiuso in locale e lo porta fino
alla merge, oppure lo rimanda indietro se la CI è rossa. Lo stato della PR sta su GitHub; non serve
memoria di sessione, quindi ogni invocazione ricostruisce da lì dove si è rimasti.

Autorizzazione: l'utente ha chiesto esplicitamente di aprire la PR e di fare il merge quando la CI è
verde. Questo copre solo il branch di sessione del task corrente; non vale per altri branch o altri task.

## 1. Verifica che il lavoro sia pronto

- Branch corrente: `git branch --show-current`. Deve essere un branch `feat/…`, `fix/…`, `chore/…` o
  quello di sessione indicato in `CLAUDE.md` (`claude/…`). Mai `main`: se sei su `main`, fermati e segnalalo.
- Albero pulito: `git status --short`. Se ci sono modifiche non committate del task, committale prima
  (Conventional Commits, con le righe di attribuzione previste dalla sessione). Non committare `.env` o credenziali.
- Controlli locali, senza ripeterli se già passati in questa sessione senza modifiche successive:
  `.github/scripts/controlla-regole.sh` e `.github/scripts/controlla-doc.sh` senza errori. Se manca
  la documentazione del task, non andare avanti: rimanda a `/coordina`.
- Allinea con `origin/main`: `git fetch origin main`, poi `git merge --no-edit origin/main` solo se il
  merge è pulito. Un conflitto non si risolve qui: rimanda a `/coordina`.

## 2. Push

- `git push -u origin <branch>`. Riprova fino a 4 volte in caso di errore di rete, con backoff.
- Se il push è rifiutato perché il remoto ha commit che non hai, non fare force push: vedi le regole
  di Git in `CLAUDE.md` (merge di `FETCH_HEAD`, poi push).

## 3. Apri la PR (solo se non esiste già)

Cerca una PR aperta per il branch:

```bash
gh api "repos/civilbeefy-adm/civilbeefy/pulls?head=civilbeefy-adm:<branch>&state=open"
```

Se esiste, usa quella e salta alla sezione 4. Altrimenti crea la PR con REST (`gh pr create` è
porcelain e può essere rifiutato; usa `gh api`):

- titolo in stile Conventional Commits, preso dal primo commit del branch o dalla voce della roadmap;
- descrizione con cosa cambia, perché, come è stato testato, e `Closes #<n>` con il numero della issue
  del task (stampato da `task.sh prendi`), così la merge chiude la issue;
- se esiste un template in `.github/pull_request_template.md`, rispetta i suoi titoli (oggi non c'è);
- chiudi con la riga di attribuzione prevista dalla sessione.

```bash
gh api -X POST repos/civilbeefy-adm/civilbeefy/pulls -f title="<titolo>" -f head="<branch>" -f base="main" -F body=@/tmp/pr-body.md
```

Scrivi il corpo in un file dentro la cartella scratchpad, non in `/tmp`. Poi segna il task come in
revisione: `.github/scripts/task.sh revisione <id> <numero PR>`.

Chiedi all'utente se vuole che tenga d'occhio la PR; per default sì, perché il merge è già autorizzato.
Iscriviti all'attività della PR con `subscribe_pr_activity` (owner, repo, numero).

## 4. Attendi la CI, senza polling

Non fare `sleep` né ricontrolli a vuoto. Dopo l'iscrizione, termina il turno: gli eventi di CI
arrivano come turni nuovi. Quando arrivano (o se la CI è già finita), controlla una volta sola lo stato
del commit head:

```bash
SHA=$(gh api repos/civilbeefy-adm/civilbeefy/pulls/<n> --jq .head.sha)
gh api repos/civilbeefy-adm/civilbeefy/commits/$SHA/check-runs --paginate -q '.check_runs[] | "\(.name)\t\(.status)\t\(.conclusion)"'
gh api repos/civilbeefy-adm/civilbeefy/commits/$SHA/status -q '.state'
```

- Tutti i check `completed` con conclusione `success`, `neutral` o `skipped`, e nessuno in corso: è **verde**.
- Almeno un `failure`, `cancelled`, `timed_out` o `action_required`: è **rossa**.
- Ancora `in_progress` o `queued`: non è ancora il momento. Termina il turno e aspetta l'evento successivo.

## 5. Verde → merge

Prima della merge, verifica due cose:

- la PR non è in bozza e non ha conflitti (`mergeable_state` in `repos/.../pulls/<n>`);
- la merge non avvia un'installazione in produzione. Il deploy è manuale (`workflow_dispatch` in
  `deploy.yml`), quindi la merge su `main` di solito non installa nulla; ma se la PR cambia
  `.github/workflows/deploy.yml`, `infra/deploy/` o un workflow che si attiva su `push` a `main` e
  installa qualcosa, **non fare merge**: spiega all'utente cosa cambia e chiedi conferma, perché
  `CLAUDE.md` vieta installazioni in produzione senza approvazione umana.

Altrimenti fai squash merge (REST, non `gh pr merge`):

```bash
gh api -X PUT repos/civilbeefy-adm/civilbeefy/pulls/<n>/merge -f merge_method=squash -f commit_title="<titolo PR> (#<n>)"
```

Dopo la merge: `.github/scripts/task.sh chiudi <id>` (o lascia che `Closes #<n>` chiuda la issue, e
verifica), e riporta all'utente il numero della PR e che il branch è entrato in `main`. Poi
`unsubscribe_pr_activity`. Non cancellare il branch senza che l'utente lo chieda.

## 6. Rossa → /coordina, poi ripeti

Se la CI è rossa:

1. Leggi la causa senza riempire il contesto: usa l'agente `ricercatore-ci` o, per un log breve,
   il log del check fallito. Non incollare log interi.
2. Non rendere verde la CI in modi disonesti: niente test disabilitati o saltati, niente cambi di
   regole per far passare il check.
3. Riprendi il task con `/coordina` per fare le correzioni necessarie, sullo stesso branch e lo stesso
   task. Non aprire una PR nuova.
4. Quando `/coordina` ha finito le fix e i controlli locali passano, **richiama questa skill** (`pubblica-pr`):
   commit delle correzioni, push, e di nuovo dalla sezione 3 (la PR esiste già, quindi si va alla 4).

Il ciclo si ripete finché la CI è verde o l'utente interviene. Dopo tre rossi di fila sullo stesso
problema, fermati, riassumi cosa non funziona e chiedi all'utente come procedere.

## Regole

- Una PR per branch, un branch per task: non riusare il branch di un altro task.
- Mai force push su un branch con PR aperta; mai riscrivere la storia di `main`.
- Mai mergiare con CI non ancora finita, anche se i check già visibili sono verdi.
- Ogni commento o risposta su GitHub chiude con il footer previsto dalla sessione.
- Se GitHub non risponde o un'API rifiuta la richiesta, riporta l'errore esatto e non ritentare
  la stessa chiamata più di una volta.
