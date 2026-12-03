#!/usr/bin/env bash
# Aggiorna nel .env della macchina le voci S3_* ricevute dal workflow «Aggiorna env»
# (secret e variabili dell'environment production). Non tocca nessun'altra voce.
# Una voce con valore vuoto non si modifica (per non cancellare per errore una configurazione che
# funziona). Si esegue come l'utente del deploy, proprietario del .env: nessun sudo.
# Uso: aggiorna-env.sh <cartella-app> <S3_ENDPOINT> <S3_REGION> <S3_BUCKET> <S3_ACCESS_KEY> \
#        <S3_SECRET_KEY> <S3_FORCE_PATH_STYLE> <S3_RELEASES_BUCKET> <S3_AMMINISTRAZIONE_BUCKET> \
#        <S3_AMMINISTRAZIONE_ACCESS_KEY> <S3_AMMINISTRAZIONE_SECRET_KEY>
set -euo pipefail

app_dir="$1"
env_file="$app_dir/.env"
[ -f "$env_file" ] || { echo "::error::Manca $env_file: esegui prima Prepara server."; exit 1; }

names=(S3_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY S3_FORCE_PATH_STYLE \
  S3_RELEASES_BUCKET S3_AMMINISTRAZIONE_BUCKET S3_AMMINISTRAZIONE_ACCESS_KEY S3_AMMINISTRAZIONE_SECRET_KEY)
shift

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
cat "$env_file" > "$tmp"

for name in "${names[@]}"; do
  value="${1-}"
  shift || true
  if [ -z "$value" ]; then
    echo "Invariata: $name (valore vuoto)."
    continue
  fi
  # Niente sed: i segreti possono contenere | & \ e altri caratteri speciali.
  action="Aggiunta"
  if grep -q "^${name}=" "$tmp"; then
    action="Aggiornata"
    grep -v "^${name}=" "$tmp" > "$tmp.new" || true
    mv "$tmp.new" "$tmp"
  fi
  printf '%s=%s\n' "$name" "$value" >> "$tmp"
  echo "$action: $name."
done

# Si riscrive il file esistente (stesso proprietario e permessi 600), senza sostituirlo.
cat "$tmp" > "$env_file"
