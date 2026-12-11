#!/usr/bin/env bash
# Controlli meccanici delle regole di CLAUDE.md sulle sole righe aggiunte rispetto a origin/main (ADR 0049).
# Costo in token: zero. Cerca ciò che un grep sa trovare (tabelle senza RLS, colori fissi, <input type="date">,
# version() Dexie modificate…), così la revisione con il modello si occupa solo del giudizio.
#
#   .github/scripts/controlla-regole.sh        # esce con 1 se trova ERRORI; gli AVVISI non bloccano
#   BASE_REF=origin/main                       # confronto (predefinito)
#
# Una riga che contiene «regole: ok» è ignorata (eccezione motivata, ad esempio un colore del marchio);
# una migrazione può dichiarare `-- regole: senza-rls` o `-- regole: senza-sync` per le tabelle tecniche.
set -uo pipefail

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2> /dev/null || pwd)}" || exit 1
base="${BASE_REF:-origin/main}"
git rev-parse --verify --quiet "$base" > /dev/null 2>&1 || { echo "controlla-regole: $base non trovato, controllo saltato"; exit 0; }

# Confronto dal punto in cui il branch si è staccato: se origin/main è avanzato, le sue modifiche non sono «righe aggiunte».
base_visibile="$base"
base="$(git merge-base "$base" HEAD 2> /dev/null || echo "$base")"

errori=0
avvisi=0
err() { echo "ERRORE  $1"; errori=$((errori + 1)); }
avv() { echo "AVVISO  $1"; avvisi=$((avvisi + 1)); }

mapfile -t toccati < <({ git diff --name-only --diff-filter=AMR "$base" 2> /dev/null; git ls-files -o --exclude-standard; } | sort -u)
[ "${#toccati[@]}" -gt 0 ] || { echo "controlla-regole: nessuna modifica rispetto a $base_visibile"; exit 0; }

nuovo() { ! git cat-file -e "$base:$1" 2> /dev/null; } # file assente in base
aggiunte() { # righe aggiunte di un file (tutte se è nuovo), senza quelle con l'eccezione «regole: ok»
  { if nuovo "$1"; then cat "$1"; else git diff -U0 "$base" -- "$1" | grep '^+' | grep -v '^+++' | sed 's/^+//'; fi; } 2> /dev/null | grep -v 'regole: ok'
}
trova() { # file, regex estesa → righe aggiunte che corrispondono
  aggiunte "$1" | grep -E -- "$2" | head -3
}

for f in "${toccati[@]}"; do
  [ -f "$f" ] || continue
  case "$f" in
    # --- file .env e segreti ------------------------------------------------------------------------
    *.env | *.env.local) err "$f: file .env tracciato (mai nel repository)" ;;
  esac
  if [[ "$f" != *.png && "$f" != *.jpg && "$f" != *.ico && "$f" != *.woff* && "$f" != *.lock && "$f" != */package-lock.json ]]; then
    if r="$(trova "$f" '(ghp_|github_pat_)[A-Za-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}')" && [ -n "$r" ]; then
      err "$f: sembra contenere un segreto"
    fi
  fi

  case "$f" in
    # --- migrazioni nuove: RLS e colonne di sincronizzazione ----------------------------------------
    apps/api/src/main/resources/db/migration/V*.sql)
      nuovo "$f" || continue
      for t in $(grep -oiE 'CREATE TABLE( IF NOT EXISTS)? +[a-z_0-9]+' "$f" | awk '{print tolower($NF)}'); do
        grep -qiE "enable_tenant_rls\('$t'\)" "$f" || grep -q 'regole: senza-rls' "$f" ||
          err "$f: tabella $t senza CALL enable_tenant_rls('$t') (o «-- regole: senza-rls» se tecnica)"
        grep -qiE "add_sync_columns\('$t'\)" "$f" || grep -q 'regole: senza-sync' "$f" ||
          err "$f: tabella $t senza CALL add_sync_columns('$t') (o «-- regole: senza-sync»)"
      done
      if [ -n "$(trova "$f" 'BYPASSRLS|SUPERUSER|row_security *= *off')" ]; then err "$f: bypass della RLS"; fi
      ;;
    # --- web ---------------------------------------------------------------------------------------
    apps/web/src/*.spec.ts) ;;
    apps/web/src/*.ts | apps/web/src/*.html | apps/web/src/*.scss | apps/web/src/*.css)
      [ -n "$(trova "$f" 'type="date"')" ] && err "$f: <input type=\"date\"> nativo: usa app-campo-data"
      [ -n "$(trova "$f" '(color|background|fill|stroke|border|shadow)[^;{}]*#[0-9a-fA-F]{3,8}\b')" ] &&
        err "$f: colore fisso: usa var(--mat-sys-…) (eccezione motivata: «regole: ok» sulla riga)"
      [ -n "$(trova "$f" 'fonts\.(googleapis|gstatic)|cdn\.jsdelivr|unpkg\.com|cdnjs')" ] && err "$f: risorsa esterna (font/CDN): font e icone restano nell'app"
      case "$f" in
        apps/web/src/app/db/* | apps/web/src/app/core/privacy/* | apps/web/src/app/core/auth/*) ;;
        *) [ -n "$(trova "$f" 'localStorage|sessionStorage|document\.cookie|indexedDB')" ] &&
          avv "$f: nuovo archivio nel browser: aggiungilo a /privacy e docs/privacy-gdpr.md" ;;
      esac
      case "$f" in
        apps/web/src/app/features/*console* | apps/web/src/app/features/*piattaforma*) ;;
        apps/web/src/app/features/*)
          [ -n "$(trova "$f" 'http[A-Za-z]*\.(post|put|patch|delete)\(')" ] &&
            avv "$f: scrittura diretta alle API: passa da SincronizzazioneService.enqueue() (outbox)"
          ;;
      esac
      ;;
    # --- backend: controller nuovi senza permesso -----------------------------------------------------
    apps/api/src/main/java/*Controller.java)
      nuovo "$f" && ! grep -q '@PreAuthorize' "$f" && avv "$f: controller nuovo senza @PreAuthorize (pubblico di proposito?)"
      ;;
  esac
done

# --- Dexie: mai modificare le version() esistenti; tabella nuova → DatiLocaliService.clear() --------
db="apps/web/src/app/db/db-locale.ts"
if printf '%s\n' "${toccati[@]}" | grep -qx "$db" && ! nuovo "$db"; then
  if git diff -U0 "$base" -- "$db" | grep '^-' | grep -v '^---' | grep -qE 'version\(|^-\s*[a-zA-Z_]+:\s*[`'"'"'"]'; then
    err "$db: modificata una version() esistente: aggiungine una nuova"
  fi
  printf '%s\n' "${toccati[@]}" | grep -q 'core/privacy/dati-locali.service.ts' ||
    avv "$db: se hai aggiunto una tabella, includila in DatiLocaliService.clear() (privacy, ADR 0008)"
fi

# --- documentazione: codice toccato, roadmap no -------------------------------------------------------
if printf '%s\n' "${toccati[@]}" | grep -qE '^apps/(api|web)/src/(main|app)/' && ! printf '%s\n' "${toccati[@]}" | grep -qx 'docs/roadmap.md'; then
  avv "docs/roadmap.md non toccato: se la PR completa o avanza una voce, aggiornane lo stato"
fi

echo "controlla-regole: $errori errori, $avvisi avvisi (su ${#toccati[@]} file rispetto a $base_visibile)"
[ "$errori" -eq 0 ]
