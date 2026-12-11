#!/usr/bin/env bash
# Genera docs/decisioni/README.md: indice degli ADR (numero, titolo, stato) letto dai file stessi (ADR 0054).
#   .github/scripts/indice-adr.sh            # riscrive l'indice
#   .github/scripts/indice-adr.sh --controlla  # esce con 1 se l'indice non è aggiornato
set -uo pipefail
export LC_ALL=C.UTF-8
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2> /dev/null || pwd)}" || exit 1
cartella=docs/decisioni
fuori="$(mktemp)"
{
  echo "# Decisioni di architettura (ADR)"
  echo
  echo "Una decisione per file, numerata. Si legge quella pertinente prima di cambiare una scelta; non si riscrive la storia: una decisione superata resta, con lo stato «superata»."
  echo "Il numero si prenota con \`.github/scripts/task.sh prendi <id> --adr\`. L'indice si rigenera con \`.github/scripts/indice-adr.sh\` (non si modifica a mano)."
  echo
  echo "| N. | Decisione | Stato |"
  echo "|----|-----------|-------|"
  for f in "$cartella"/[0-9][0-9][0-9][0-9]-*.md; do
    nome="$(basename "$f")"
    numero="${nome%%-*}"
    titolo="$(grep -m1 '^# ' "$f" | sed -e 's/^# *//' -e 's/^ADR *[0-9]* *[—–-] *//' | tr '|' '/')"
    stato="$(grep -m1 -iE '^[-*> ]*Stato\*{0,2}:' "$f" | sed -E 's/^[-*> ]*[Ss]tato\*{0,2}: *//; s/\*//g; s/ *\(.*$//; s/[.;].*$//; s/ il [0-9-]+.*$//' | cut -c1-30)"
    echo "| $numero | [${titolo:-$nome}]($nome) | ${stato:-—} |"
  done
} > "$fuori"
if [ "${1:-}" = "--controlla" ]; then
  diff -q "$fuori" "$cartella/README.md" > /dev/null 2>&1 && { rm -f "$fuori"; echo "indice ADR aggiornato"; exit 0; }
  rm -f "$fuori"; echo "indice ADR non aggiornato: esegui .github/scripts/indice-adr.sh" >&2; exit 1
fi
mv "$fuori" "$cartella/README.md"
echo "indice scritto: $(grep -c '^| [0-9]' "$cartella/README.md") decisioni"
