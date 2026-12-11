#!/usr/bin/env bash
# Hook SessionStart: stampa il contesto minimo di una sessione di lavoro.
#
# Quello che stampa finisce nel contesto del modello a ogni avvio di sessione: resta quindi
# deliberatamente sotto le ~10 righe. Niente installazioni, niente fetch, niente scritture:
# solo lettura di git, docs/roadmap.md e della cartella delle migrazioni.
#
# Prova a mano:  echo '{"source":"startup"}' | .claude/hooks/session-start.sh
set -uo pipefail

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

# --- 0. su quali avvii parlare ----------------------------------------------
# startup/clear/compact: il contesto è vuoto o è stato riassunto, il promemoria serve.
# resume: la sessione riprende con il suo contesto, ripeterlo è solo spesa.
sorgente=""
if [ ! -t 0 ]; then
  ingresso="$(timeout 5 cat || true)"
  if command -v jq > /dev/null 2>&1 && [ -n "$ingresso" ]; then
    sorgente="$(printf '%s' "$ingresso" | jq -r '.source // ""' 2> /dev/null || true)"
  fi
fi
[ "$sorgente" = "resume" ] && exit 0

accorcia() { # testo, lunghezza massima: taglia solo su uno spazio, mai dentro un carattere UTF-8
  sed -e 's/\[\([^]]*\)\]([^)]*)/\1/g' -e 's/[*`]//g' <<< "$1" \
    | awk -v massimo="$2" '{
        if (length($0) <= massimo) { print; next }
        taglio = 0
        for (i = 1; i <= massimo; i++) if (substr($0, i, 1) == " ") taglio = i
        print (taglio ? substr($0, 1, taglio - 1) " …" : $0)
      }'
}

echo "== Civil Beefy: contesto di sessione =="

# --- 1. branch e scostamento da main ----------------------------------------
branch="$(git branch --show-current 2> /dev/null || true)"
if [ -z "$branch" ]; then
  echo "Git: nessun branch (checkout staccato o repository assente)"
else
  posizione=""
  if git rev-parse --verify --quiet origin/main > /dev/null 2>&1; then
    if conteggio="$(git rev-list --left-right --count origin/main...HEAD 2> /dev/null)"; then
      posizione=" — +$(cut -f2 <<< "$conteggio") commit su origin/main, $(cut -f1 <<< "$conteggio") da riprendere"
    fi
  fi
  sporchi="$(git status --porcelain 2> /dev/null | wc -l | tr -d ' ')"
  [ "$sporchi" != "0" ] && posizione="$posizione — $sporchi file non committati"
  echo "Branch: $branch$posizione"
fi

# --- 2. pull request aperta --------------------------------------------------
# Solo lettura via REST (la GraphQL non è disponibile in sessione). Senza rete o senza gh
# la riga dice semplicemente che non si sa.
repo="$(git remote get-url origin 2> /dev/null | sed -e 's#^git@[^:]*:##' -e 's#^https\?://[^/]*/##' -e 's/\.git$//' || true)"
if [ -z "$branch" ] || [ -z "$repo" ] || ! command -v gh > /dev/null 2>&1; then
  echo "PR: non verificata"
else
  # Una sola richiesta: l'hook è sincrono, due timeout da 15 s sarebbero 30 s di attesa.
  # Il filtro `head` lascia al server la ricerca del branch, senza dipendere dalla paginazione.
  pr="$(timeout 15 gh api "repos/$repo/pulls?state=open&per_page=100&head=${repo%%/*}:$branch" \
    --jq 'if length == 0 then "NESSUNA" else .[0] as $p | "#\($p.number)\(if $p.draft then " (bozza)" else "" end) \($p.title)" end' \
    2> /dev/null || true)"
  case "$pr" in
    '') echo "PR: non verificata (GitHub non raggiungibile)" ;;
    NESSUNA) echo "PR: nessuna aperta su questo branch" ;;
    *) echo "PR: $(accorcia "$pr" 100)" ;;
  esac
fi

# --- 3. lavagna dei task (ADR 0048) ------------------------------------------
# Issue GitHub con etichette di stato: dice cosa è in corso e di chi e quali task liberi non
# confliggono. Se GitHub non risponde o la lavagna non è stata creata, si ripiega sulla roadmap.
lavagna=""
if [ -x .github/scripts/task.sh ] && command -v gh > /dev/null 2>&1; then
  lavagna="$(timeout 12 .github/scripts/task.sh stato --breve 2> /dev/null || true)"
  [ -n "$lavagna" ] && echo "$lavagna"
fi

# --- 3b. (ripiego) prima voce di roadmap non completata ----------------------
# Righe della tabella: | 1.4 | contenuto | V7 | ⬜ |. Si salta ✅ (fatta) e ⏸️ (attesa esterna).
if [ -z "$lavagna" ] && [ -r docs/roadmap.md ]; then
  voci="$(awk -F'|' '
    NF >= 5 {
      pr = $2; testo = $3
      # Lo stato sta nella ultima colonna non vuota: in questo modo un carattere di tabella
      # nel testo della voce non la fa sparire in silenzio dal promemoria.
      stato = ""
      for (i = NF; i >= 4 && stato == ""; i--) { stato = $i; gsub(/^[ \t]+|[ \t]+$/, "", stato) }
      gsub(/^[ \t]+|[ \t]+$/, "", pr); gsub(/^[ \t]+|[ \t]+$/, "", testo)
      if (pr !~ /^[0-9]+\.[0-9]+$/) next
      if (stato == "🟨" && corso == "") corso = pr " 🟨 " testo
      if (stato == "⬜" && fare == "") fare = pr " ⬜ " testo
    }
    END { if (corso != "") print corso; if (fare != "") print fare }
  ' docs/roadmap.md)"
  if [ -z "$voci" ]; then
    echo "Roadmap: nessuna voce da fare in docs/roadmap.md"
  else
    while IFS= read -r voce; do
      [ -n "$voce" ] && echo "Roadmap: $(accorcia "$voce" 95)"
    done <<< "$voci"
  fi
fi

# --- 4. primo numero Flyway libero (ADR 0013) -------------------------------
# Il numero è definitivo solo al merge: libero = oltre il massimo sia locale sia su origin/main.
cartella="apps/api/src/main/resources/db/migration"
if [ -d "$cartella" ]; then
  massimo_di() { sed -n 's#.*/\?V\([0-9]\+\)__.*\.sql$#\1#p' | sort -n | tail -1; }
  locale="$(find "$cartella" -maxdepth 1 -name 'V*.sql' 2> /dev/null | massimo_di)"
  remoto=""
  git rev-parse --verify --quiet origin/main > /dev/null 2>&1 &&
    remoto="$(git ls-tree -r --name-only origin/main -- "$cartella" 2> /dev/null | massimo_di)"
  # Base 10 esplicita: un file V08__… renderebbe ottale l'aritmetica e la riga fallirebbe.
  massimo=$((10#$(printf '%s\n' "${locale:-0}" "${remoto:-0}" | sort -n | tail -1)))
  echo "Flyway: prossimo libero V$((massimo + 1)) (massimo attuale V$massimo, ADR 0013)"
fi

echo "Roadmap = fonte di verità: aggiorna la voce nella stessa PR. Task: /coordina. Regole: CLAUDE.md"
