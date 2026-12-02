#!/usr/bin/env bash
# Pubblica l'app nel bucket dei rilasci (ADR 0024).
# Uso: pubblica-rilascio-s3.sh <android|windows> <cartella artifact> <commit>
#
# Carica i file in releases/<piattaforma>/<commit>/ con un nome fisso (civilbeefy.apk,
# civilbeefy-setup.exe, civilbeefy.msi: è quello che vede l'utente scaricando) e SOLO DOPO
# releases/<piattaforma>/latest.json: il manifest non punta mai a file che non ci sono ancora.
# Variabili: S3_RELEASES_BUCKET, S3_RELEASES_ACCESS_KEY, S3_RELEASES_SECRET_KEY, S3_ENDPOINT,
# S3_REGION. Non stampa mai le chiavi.
set -euo pipefail

piattaforma="$1"
src="$2"
commit="$3"

: "${S3_RELEASES_BUCKET:?manca il secret S3_RELEASES_BUCKET}"
: "${S3_RELEASES_ACCESS_KEY:?manca il secret S3_RELEASES_ACCESS_KEY}"
: "${S3_RELEASES_SECRET_KEY:?manca il secret S3_RELEASES_SECRET_KEY}"

# Chiavi della sola scrittura nei rilasci, mai quelle del server. R2 e gli altri archivi
# compatibili S3 non vogliono i checksum aggiuntivi dell'AWS CLI recente.
export AWS_ACCESS_KEY_ID="$S3_RELEASES_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$S3_RELEASES_SECRET_KEY"
export AWS_DEFAULT_REGION="${S3_REGION:-auto}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
endpoint=()
if [ -n "${S3_ENDPOINT:-}" ]; then
  endpoint=(--endpoint-url "$S3_ENDPOINT")
fi

# TAURI_CONF: tauri.conf.json del commit pubblicato (il workflow ne fa un checkout a parte).
version=$(jq -r .version "${TAURI_CONF:-apps/desktop/src-tauri/tauri.conf.json}")
base="releases/$piattaforma"

trova() { # <modello> [esclusione]: primo file corrispondente nella cartella dell'artifact
  find "$src" -type f -name "$1" ! -name "${2:-.nessuna.}" -print -quit
}

carica() { # <file locale> <nome pubblicato> <content-type>: scrive nel bucket
  aws s3api put-object "${endpoint[@]}" --bucket "$S3_RELEASES_BUCKET" \
    --key "$base/$commit/$2" --body "$1" --content-type "$3" > /dev/null
}

voce() { # <file locale> <nome pubblicato>: {file,size,sha256} per il manifest (file relativo a $base)
  jq -n --arg file "$commit/$2" --argjson size "$(wc -c < "$1" | tr -d ' ')" \
    --arg sha "$(sha256sum "$1" | cut -d ' ' -f 1)" '{file: $file, size: $size, sha256: $sha}'
}

intestazione=$(jq -n --arg version "$version" --arg commit "$commit" \
  --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '{version: $version, commit: $commit, date: $date}')

case "$piattaforma" in
  android)
    apk=$(trova '*.apk' '*-unsigned.apk')
    [ -n "$apk" ] || { echo "::error::Nessun APK firmato in $src" >&2; exit 1; }
    carica "$apk" civilbeefy.apk application/vnd.android.package-archive
    manifest=$(jq -n --argjson intestazione "$intestazione" --argjson apk "$(voce "$apk" civilbeefy.apk)" \
      '$intestazione + $apk')
    ;;
  windows)
    setup=$(trova '*-setup.exe')
    msi=$(trova '*.msi')
    if [ -z "$setup" ] || [ -z "$msi" ]; then
      echo "::error::Installer Windows non trovati in $src" >&2
      exit 1
    fi
    carica "$setup" civilbeefy-setup.exe application/octet-stream
    carica "$msi" civilbeefy.msi application/octet-stream
    manifest=$(jq -n --argjson intestazione "$intestazione" \
      --argjson setup "$(voce "$setup" civilbeefy-setup.exe)" --argjson msi "$(voce "$msi" civilbeefy.msi)" \
      '$intestazione + {setup: $setup, msi: $msi}')
    ;;
  *)
    echo "Piattaforma sconosciuta: $piattaforma (android o windows)" >&2
    exit 1
    ;;
esac

# Formati letti da RilascioAndroidDto.Manifest (file, size, sha256 al primo livello) e da
# RilascioWindowsDto.Manifest (setup e msi).
file_manifest=$(mktemp)
printf '%s\n' "$manifest" > "$file_manifest"
aws s3api put-object "${endpoint[@]}" --bucket "$S3_RELEASES_BUCKET" \
  --key "$base/latest.json" --body "$file_manifest" \
  --content-type application/json --cache-control no-cache > /dev/null

echo "Rilascio $piattaforma $version ($commit) pubblicato nel bucket dei rilasci."
