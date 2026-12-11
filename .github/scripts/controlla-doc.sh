#!/usr/bin/env bash
# Controlli meccanici sull'allineamento della documentazione (voce 0.6, ADR 0052/0054). Costo in token: zero.
#
#   .github/scripts/controlla-doc.sh        # esce con 1 solo se trova ERRORI; gli AVVISI non bloccano
#   BASE_REF=origin/main                    # confronto per gli avvisi sulla diff (predefinito)
#
# ERRORI (stato attuale, sempre verificabile):
#   - link relativi nei file .md verso file che non esistono;
#   - tabelle create dalle migrazioni Flyway che docs/database.md non nomina.
# AVVISI (sulla diff del branch):
#   - migrazione nuova o modificata senza toccare docs/database.md;
#   - workflow o infra/deploy toccati senza toccare docs/deploy-cloud.md;
#   - un modulo toccato nel codice senza toccare la sua scheda o docs/roadmap.md è già coperto da controlla-regole.sh.
# Eccezione per un link: scrivere `doc: ok` sulla stessa riga.
set -uo pipefail

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2> /dev/null || pwd)}" || exit 1
export LC_ALL=C.UTF-8
errori=0
avvisi=0
err() { echo "ERRORE  $1"; errori=$((errori + 1)); }
avv() { echo "AVVISO  $1"; avvisi=$((avvisi + 1)); }

# --- 1. link relativi rotti -------------------------------------------------------------------------------------
while IFS= read -r f; do
  dir="$(dirname "$f")"
  # estrae i bersagli di [testo](bersaglio), senza blocchi di codice recintati
  while IFS=: read -r riga bersaglio; do
    percorso="${bersaglio%%#*}"
    [ -n "$percorso" ] || continue
    case "$percorso" in http://* | https://* | mailto:* | tel:*) continue ;; esac
    [ -e "$dir/$percorso" ] || err "$f:$riga link verso «$percorso», che non esiste"
  done < <(awk '
    /^```/ { dentro = !dentro; next }
    dentro { next }
    /doc: ok/ { next }
    {
      riga = $0
      while (match(riga, /\]\([^)[:space:]]+\)/)) {
        b = substr(riga, RSTART + 2, RLENGTH - 3)
        print NR ":" b
        riga = substr(riga, RSTART + RLENGTH)
      }
    }' "$f")
done < <(git ls-files 'README.md' 'docs/*.md' 'docs/**/*.md' 'apps/**/README.md' 'infra/**/README.md' | sort -u)

# --- 2. tabelle delle migrazioni non descritte in database.md -------------------------------------------------
if [ -f docs/database.md ]; then
  while IFS= read -r t; do
    grep -q "\`$t\`" docs/database.md || err "docs/database.md non nomina la tabella «$t» (creata da una migrazione)"
  done < <(grep -hiE '^[[:space:]]*create table( if not exists)?[[:space:]]+[a-z_]+' apps/api/src/main/resources/db/migration/*.sql 2> /dev/null |
    sed -E 's/^[[:space:]]*create table( if not exists)?[[:space:]]+([a-z_0-9]+).*/\2/I' | sort -u)
fi

# --- 3. avvisi sulla diff -----------------------------------------------------------------------------------
base="${BASE_REF:-origin/main}"
if git rev-parse --verify --quiet "$base" > /dev/null 2>&1; then
  base="$(git merge-base "$base" HEAD 2> /dev/null || echo "$base")"
  mapfile -t toccati < <({ git diff --name-only --diff-filter=AMR "$base" 2> /dev/null; git ls-files -o --exclude-standard; } | sort -u)
  tocca() { printf '%s\n' "${toccati[@]}" | grep -qE "$1"; }
  if tocca '^apps/api/src/main/resources/db/migration/' && ! tocca '^docs/database\.md$'; then
    avv "migrazione toccata: aggiorna docs/database.md se cambiano tabelle o colonne descritte"
  fi
  if tocca '^(\.github/workflows/|infra/deploy/)' && ! tocca '^docs/deploy-cloud\.md$'; then
    avv "workflow o infra/deploy toccati: controlla se docs/deploy-cloud.md va aggiornato"
  fi
fi

echo "controlla-doc: $errori errori, $avvisi avvisi"
[ "$errori" -eq 0 ]
