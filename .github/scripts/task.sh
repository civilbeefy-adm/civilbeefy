#!/usr/bin/env bash
# Lavagna dei task (ADR 0048): una issue GitHub per voce aperta della roadmap, con etichette di stato.
# Serve a due sessioni Claude che lavorano in parallelo su task diversi senza pestarsi i piedi.
#
#   task.sh stato [--breve]             lavagna: in corso, liberi compatibili, numeri Flyway prenotati
#   task.sh prendi <id> [--migrazione] [--forza]
#                                       prende un task libero (id = numero della roadmap, es. 1.17a)
#   task.sh revisione <id> [<pr>]       il task passa «in revisione» (PR aperta)
#   task.sh rilascia <id>               lascia il task (abbandono): torna libero
#   task.sh chiudi <id>                 task finito a mano (di norma lo chiude il merge della PR)
#   task.sh semina [--prova]            crea le issue mancanti dalle voci aperte di docs/roadmap.md
#
# Solo `gh api` (REST): `gh issue` e GraphQL non funzionano in sessione. Chi agisce si riconosce dalla
# variabile d'ambiente CLAUDE_UTENTE (claude-1, claude-2…): niente account GitHub diversi richiesti.
#
# Il blocco è atomico: chi prende un task scrive un commento «claim»; vince il primo commento (id più
# basso) dopo l'ultimo «rilascio». Chi perde ritira il proprio e sceglie un altro task.
set -uo pipefail

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2> /dev/null || pwd)}" || exit 1

repo="$(git remote get-url origin 2> /dev/null | sed -e 's#^git@[^:]*:##' -e 's#^https\?://[^/]*/##' -e 's/\.git$//')"
api="repos/$repo"
utente="${CLAUDE_UTENTE:-}"
migrazioni="apps/api/src/main/resources/db/migration"
breve=0

die() { echo "task.sh: $*" >&2; exit 1; }
richiede_utente() {
  [[ "$utente" =~ ^claude-[a-z0-9]+$ ]] || die "imposta CLAUDE_UTENTE (claude-1, claude-2…) nelle variabili d'ambiente dell'utente"
}

# --- lettura: tutte le issue aperte con etichetta `task`, normalizzate --------------------------------
# Campi: n, id (dal titolo «[1.17a] …»), titolo, stato (libero|in-corso|in-revisione), utente,
# flyway (etichetta flyway-V25), tocca / caldi / dipende (righe «tocca: a, b» nel corpo della issue).
JQ_NORMALIZZA='
  def lista($k): ((.body // "") | gsub("\r"; "") | split("\n") | map(select(startswith($k + ":"))) | (first // ""))
    | ltrimstr($k + ":") | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""));
  add // [] | map(select(has("pull_request") | not)) | map({
    n: .number, titolo: .title,
    id: (.title | capture("^\\[(?<i>[^]]+)\\]").i),
    stato: (if any(.labels[]; .name == "in-revisione") then "in-revisione"
            elif any(.labels[]; .name == "in-corso") then "in-corso" else "libero" end),
    utente: ([.labels[].name | select(startswith("claude-"))] | (first // "")),
    flyway: ([.labels[].name | select(startswith("flyway-V")) | ltrimstr("flyway-")] | (first // "")),
    tocca: lista("tocca"), caldi: lista("caldi"), dipende: lista("dipende")
  })'

carica() {
  local p r tutto=""
  for p in 1 2 3; do
    r="$(gh api -X GET "$api/issues" -f state=open -f labels=task -f sort=created -f direction=asc -f per_page=100 -f page="$p" 2> /dev/null)" || return 1
    [ "$(jq length <<< "$r")" = 0 ] && break
    tutto+="$r"$'\n'
  done
  jq -s "$JQ_NORMALIZZA" <<< "$tutto"
}

# conflitti <json> <id>: una riga per ogni task occupato che confligge con quello candidato.
conflitti() {
  jq -r --arg id "$2" '
    (map(select(.id == $id)) | first) as $c
    | map(select(.stato != "libero" and .id != $id))[] | . as $o
    | [$c.tocca[]  | select(. as $m | $o.tocca  | any(.[]; . == $m))] as $mod
    | [$c.caldi[]  | select(. as $m | $o.caldi  | any(.[]; . == $m))] as $cal
    | ([$c.dipende[] | select(. == $o.id)] + [$o.dipende[] | select(. == $c.id)]) as $dip
    | if ($mod | length) > 0 then "CONFLITTO con \($o.id) (\($o.utente)): stesso modulo \($mod | join(","))"
      elif ($dip | length) > 0 then "CONFLITTO con \($o.id) (\($o.utente)): dipendenza"
      elif ($cal | length) > 0 then "AVVISO con \($o.id) (\($o.utente)): zone condivise \($cal | join(","))"
      else empty end' <<< "$1"
}

massimo_flyway() { # massimo tra cartella locale, origin/main e numeri prenotati nelle etichette
  local locale remoto prenotati="$1"
  mx() { sed -n 's#.*/\?V\([0-9]\+\)__.*\.sql$#\1#p' | sort -n | tail -1; }
  locale="$(find "$migrazioni" -maxdepth 1 -name 'V*.sql' 2> /dev/null | mx)"
  remoto="$(git ls-tree -r --name-only origin/main -- "$migrazioni" 2> /dev/null | mx)"
  printf '%s\n' "${locale:-0}" "${remoto:-0}" "${prenotati:-0}" | sort -n | tail -1
}

# --- stato ------------------------------------------------------------------------------------------
cmd_stato() {
  local json occupati liberi compat id riga n=0 altri=0 prenotati
  json="$(carica)" || { [ "$breve" = 1 ] && exit 0; die "GitHub non raggiungibile"; }
  [ "$(jq length <<< "$json")" = 0 ] && {
    [ "$breve" = 1 ] && exit 0
    die "nessuna issue con etichetta «task»: esegui «task.sh semina»"
  }
  occupati="$(jq -r 'map(select(.stato != "libero")) | map("\(.id) \(.utente)\(if .stato == "in-revisione" then " (PR)" else "" end)") | join(" · ")' <<< "$json")"
  echo "Lavagna task (tu: ${utente:-CLAUDE_UTENTE non impostata})"
  echo "In corso: ${occupati:-nessuno}"
  compat=""
  while IFS= read -r id; do
    riga="$(conflitti "$json" "$id" | grep -c '^CONFLITTO')"
    if [ "$riga" = 0 ]; then
      n=$((n + 1))
      [ "$n" -le 4 ] && compat+="${compat:+, }$id"
    else
      altri=$((altri + 1))
    fi
  done < <(jq -r '.[] | select(.stato == "libero") | .id' <<< "$json")
  echo "Liberi compatibili: ${compat:-nessuno}$([ "$altri" -gt 0 ] && echo " (+$altri in conflitto con i task in corso)")"
  prenotati="$(jq -r 'map(select(.flyway != "")) | map("\(.flyway) (\(.id))") | join(", ")' <<< "$json")"
  [ -n "$prenotati" ] && echo "Flyway prenotati: $prenotati"
  [ "$breve" = 1 ] || echo "Per prendere un task: .github/scripts/task.sh prendi <id> [--migrazione]"
  return 0
}

# --- trova una issue per id --------------------------------------------------------------------------
numero_di() { # <json> <id>
  jq -r --arg id "$2" 'map(select(.id == $id)) | (first // empty) | .n' <<< "$1"
}

togli_etichette() { # <n> <json>: toglie stato, utente e prenotazione Flyway di quella issue
  local e
  # shellcheck disable=SC2046  (i nomi delle etichette non hanno spazi)
  for e in in-corso in-revisione $(jq -r --argjson n "$1" '.[] | select(.n == $n)
      | [.utente, (if .flyway != "" then "flyway-" + .flyway else "" end)] | .[] | select(. != "")' <<< "$2"); do
    gh api -X DELETE "$api/issues/$1/labels/$e" > /dev/null 2>&1
  done
  return 0
}

# --- prendi -----------------------------------------------------------------------------------------
cmd_prendi() {
  local id="" migr=0 forza=0 a json n stato tuoi c elenco commenti vincitore branch riga num
  for a in "$@"; do
    case "$a" in
      --migrazione) migr=1 ;;
      --forza) forza=1 ;;
      *) id="$a" ;;
    esac
  done
  [ -n "$id" ] || die "uso: task.sh prendi <id> [--migrazione] [--forza]"
  richiede_utente
  json="$(carica)" || die "GitHub non raggiungibile"
  n="$(numero_di "$json" "$id")"
  [ -n "$n" ] || die "task $id non trovato tra le issue aperte (chiuso, o manca: «task.sh semina»)"
  stato="$(jq -r --argjson n "$n" '.[] | select(.n == $n) | "\(.stato) \(.utente)"' <<< "$json")"
  [ "${stato%% *}" = "libero" ] || die "task $id già occupato: $stato"
  tuoi="$(jq -r --arg u "$utente" 'map(select(.stato == "in-corso" and .utente == $u)) | map(.id) | join(",")' <<< "$json")"
  [ -z "$tuoi" ] || die "hai già un task in corso ($tuoi): una sessione, una storia. Chiudilo, mandalo in revisione o rilascialo"
  elenco="$(conflitti "$json" "$id")"
  if grep -q '^CONFLITTO' <<< "$elenco" && [ "$forza" = 0 ]; then
    echo "$elenco" >&2
    die "task $id in conflitto con un task in corso: scegline un altro (o --forza, dopo averne parlato)"
  fi

  branch="$(git branch --show-current 2> /dev/null)"
  c="$(gh api -X POST "$api/issues/$n/comments" -f body="<!-- claim --> $utente branch=${branch:-?} $(date -u +%FT%TZ)" --jq .id)" || die "commento non scritto"
  commenti="$(gh api -X GET "$api/issues/$n/comments" -f per_page=100)" || die "commenti non letti"
  vincitore="$(jq -r '
    (map(select(.body | startswith("<!-- rilascio -->")) | .id) | (max // 0)) as $r
    | map(select((.body | startswith("<!-- claim -->")) and .id > $r) | .id) | min' <<< "$commenti")"
  if [ "$vincitore" != "$c" ]; then
    gh api -X DELETE "$api/issues/comments/$c" > /dev/null 2>&1
    die "task $id preso un attimo prima da un'altra sessione: scegline un altro"
  fi

  local etichette=(-f "labels[]=in-corso" -f "labels[]=$utente")
  if [ "$migr" = 1 ]; then
    num="$(massimo_flyway "$(jq -r '[.[] | .flyway | select(. != "") | ltrimstr("V") | tonumber] | max // 0' <<< "$json")")"
    num=$((10#$num + 1))
    etichette+=(-f "labels[]=flyway-V$num")
    echo "Flyway prenotato: V$num"
  fi
  gh api -X POST "$api/issues/$n/labels" "${etichette[@]}" > /dev/null || die "etichette non scritte"
  echo "Preso $id (issue #$n) come $utente."
  [ -n "$elenco" ] && echo "$elenco"
  return 0
}

# --- revisione / rilascia / chiudi -------------------------------------------------------------------
trova_mio() { # id → imposta json, n; deve essere occupato da chi chiama
  json="$(carica)" || die "GitHub non raggiungibile"
  n="$(numero_di "$json" "$1")"
  [ -n "$n" ] || die "task $1 non trovato tra le issue aperte"
}

cmd_revisione() {
  local json n
  [ -n "${1:-}" ] || die "uso: task.sh revisione <id> [<pr>]"
  trova_mio "$1"
  gh api -X POST "$api/issues/$n/labels" -f "labels[]=in-revisione" > /dev/null || die "etichetta non scritta"
  gh api -X DELETE "$api/issues/$n/labels/in-corso" > /dev/null 2>&1
  [ -n "${2:-}" ] && gh api -X POST "$api/issues/$n/comments" -f body="In revisione: PR #$2" > /dev/null
  echo "Task $1: in revisione."
}

cmd_rilascia() {
  local json n
  [ -n "${1:-}" ] || die "uso: task.sh rilascia <id>"
  richiede_utente
  trova_mio "$1"
  togli_etichette "$n" "$json"
  gh api -X POST "$api/issues/$n/comments" -f body="<!-- rilascio --> rilasciato da $utente $(date -u +%FT%TZ)" > /dev/null
  echo "Task $1: di nuovo libero."
}

cmd_chiudi() {
  local json n
  [ -n "${1:-}" ] || die "uso: task.sh chiudi <id>"
  richiede_utente
  trova_mio "$1"
  togli_etichette "$n" "$json"
  gh api -X PATCH "$api/issues/$n" -f state=closed -f state_reason=completed > /dev/null || die "issue non chiusa"
  echo "Task $1: fatto (issue #$n chiusa). Ricorda lo stato ✅ in docs/roadmap.md, nella stessa PR."
}

# --- semina -----------------------------------------------------------------------------------------
cmd_semina() {
  local prova=0 esistenti id testo titolo moduli corpo creati=0 e
  [ "${1:-}" = "--prova" ] && prova=1
  [ -r docs/roadmap.md ] || die "docs/roadmap.md non trovato"
  if [ "$prova" = 0 ]; then
    for e in "task:0e8a16" "in-corso:fbca04" "in-revisione:1d76db" "claude-1:5319e7" "claude-2:d93f0b"; do
      gh api -X POST "$api/labels" -f name="${e%%:*}" -f color="${e##*:}" > /dev/null 2>&1 || true
    done
  fi
  esistenti="$(for p in 1 2 3; do gh api -X GET "$api/issues" -f state=all -f labels=task -f per_page=100 -f page="$p" --jq '.[].title' 2> /dev/null; done)"
  while IFS=$'\t' read -r id testo; do
    [ -n "$id" ] || continue
    grep -qF "[$id] " <<< "$esistenti" && continue
    titolo="$(sed -e 's/\[\([^]]*\)\]([^)]*)/\1/g' -e 's/[*`]//g' <<< "$testo" | awk -v m=80 '{
      if (length($0) <= m) { print; next }
      t = 0; for (i = 1; i <= m; i++) if (substr($0, i, 1) == " ") t = i
      print (t ? substr($0, 1, t - 1) " …" : substr($0, 1, m)) }')"
    moduli="$(grep -o 'moduli/[a-z0-9-]*\.md' <<< "$testo" | grep -v '_modello' | sed 's#moduli/##;s#\.md##' | sort -u | paste -sd, - | sed 's/,/, /g')"
    corpo="$(sed -e 's/\[\([^]]*\)\]([^)]*)/\1/g' -e 's/[*`]//g' <<< "$testo")"
    corpo="$corpo"$'\n\n'"Fonte: docs/roadmap.md, voce $id. Lo stato definitivo (✅) si aggiorna nella PR che la completa."
    corpo="$corpo"$'\n\n'"tocca: $moduli"$'\n'"caldi: "$'\n'"dipende: "
    if [ "$prova" = 1 ]; then
      echo "[$id] $titolo   (tocca: ${moduli:-—})"
    else
      gh api -X POST "$api/issues" -f title="[$id] $titolo" -f body="$corpo" -f "labels[]=task" > /dev/null \
        && echo "creata [$id]" || echo "ERRORE su [$id]" >&2
    fi
    creati=$((creati + 1))
  done < <(awk -F'|' '
    NF >= 5 {
      id = $2; gsub(/^[ \t]+|[ \t]+$/, "", id)
      if (id !~ /^[0-9]+\.[0-9]+[a-z]?$/) next
      stato = ""
      for (i = NF; i >= 4 && stato == ""; i--) { stato = $i; gsub(/^[ \t]+|[ \t]+$/, "", stato) }
      if (stato !~ /^(⬜|🟨)/) next
      testo = $3; gsub(/^[ \t]+|[ \t]+$/, "", testo)
      printf "%s\t%s\n", id, testo
    }' docs/roadmap.md)
  echo "Voci aperte da creare: $creati"
}

comando="${1:-stato}"
[ $# -gt 0 ] && shift
[ "${1:-}" = "--breve" ] && { breve=1; shift; }
case "$comando" in
  stato) cmd_stato ;;
  prendi) cmd_prendi "$@" ;;
  revisione) cmd_revisione "$@" ;;
  rilascia) cmd_rilascia "$@" ;;
  chiudi) cmd_chiudi "$@" ;;
  semina) cmd_semina "$@" ;;
  *) die "comando sconosciuto «$comando» (stato, prendi, revisione, rilascia, chiudi, semina)" ;;
esac
