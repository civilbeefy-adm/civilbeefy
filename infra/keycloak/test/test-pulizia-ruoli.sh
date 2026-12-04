#!/bin/bash
# Test di keycloak-pulizia-ruoli.sh con un kcadm finto (nessun Keycloak): anteprima senza effetti,
# rifiuti, eliminazione completa e idempotenza. Si lancia con: bash infra/keycloak/test/test-pulizia-ruoli.sh
set -uo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$AQUI/../setup/keycloak-pulizia-ruoli.sh"
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
S="$T/stato"
fallimenti=0

cat > "$T/realm.json" <<'JSON'
{"roles": {"realm": [{"name": "admin"}, {"name": "users:read"}, {"name": "users:manage"}]}}
JSON

cat > "$T/kcadm" <<'STUB'
#!/bin/bash
S="${STATO_FINTO:?}"
args="$*"
case "$1 $2" in
  "config credentials") exit 0 ;;
esac
if [ "$1" = get ]; then
  case "$args" in
    *"clientId=civil-beefy-ruoli"*) [ -e "$S/client" ] && echo rid; exit 0 ;;
    *"clients/rid/roles"*) [ -e "$S/client" ] && printf 'acme.capo\nacme.cassa\nbeta.solo\n'; exit 0 ;;
    *"clientId=admin-permissions"*) echo pc; exit 0 ;;
    *"/permission "*"name=sa-ruoli-client"*) [ -e "$S/p_client" ] && echo pid-client; exit 0 ;;
    *"/permission "*"name=sa-ruoli-composizione"*) [ -e "$S/p_comp" ] && echo pid-comp; exit 0 ;;
    *"/policy "*"name=sa-console"*) [ -e "$S/policy" ] && echo polid; exit 0 ;;
    "get roles/"*) r="${2#roles/}"; [ -e "$S/ruolo_$r" ] && exit 0; exit 1 ;;
  esac
  exit 0
fi
if [ "$1" = delete ]; then
  echo "$2" >> "$S/chiamate"
  case "$2" in
    clients/rid) rm -f "$S/client" ;;
    roles/*) rm -f "$S/ruolo_${2#roles/}" ;;
    */permission/pid-client) rm -f "$S/p_client" ;;
    */permission/pid-comp) rm -f "$S/p_comp" ;;
    */policy/polid) rm -f "$S/policy" ;;
  esac
  exit 0
fi
exit 0
STUB
chmod +x "$T/kcadm"

nuovo_stato() {
  rm -rf "$S"; mkdir -p "$S"
  touch "$S/client" "$S/p_client" "$S/p_comp" "$S/policy" "$S/ruolo_users:read" "$S/ruolo_users:manage"
}

esegui() { # esegui <variabili…> -- <argomenti>
  env KCADM="$T/kcadm" KCADM_CONFIG="$T/cfg" STATO_FINTO="$S" REALM_JSON="$T/realm.json" \
    KEYCLOAK_ADMIN=a KEYCLOAK_ADMIN_PASSWORD=b ATTESA_ACCESSO=0 TENTATIVI_ACCESSO=1 "$@"
}

verifica() { # verifica <descrizione> <atteso> <ottenuto>
  if [ "$2" = "$3" ]; then echo "ok   - $1"; else echo "FAIL - $1 (atteso «$2», ottenuto «$3»)"; fallimenti=$((fallimenti + 1)); fi
}

nuovo_stato
out=$(esegui bash "$SCRIPT" --lista 2>&1); rc=$?
verifica "anteprima: esce con 0" 0 "$rc"
verifica "anteprima: nulla eliminato" "no" "$([ -e "$S/chiamate" ] && echo si || echo no)"
verifica "anteprima: conta i ruoli per azienda" "AZIENDA	acme	2" "$(echo "$out" | grep '^AZIENDA.acme')"
verifica "anteprima: conta i ruoli-permesso" "si" "$(echo "$out" | grep -q 'Ruoli-permesso del realm: 2' && echo si || echo no)"

esegui bash "$SCRIPT" --applica > /dev/null 2>&1; rc=$?
verifica "applica senza conferma: rifiutato (3)" 3 "$rc"
esegui KEYCLOAK_PULIZIA_RUOLI=conferma SORGENTE_PERMESSI=ibrido PULIZIA_BACKFILL_VERIFICATO=si bash "$SCRIPT" --applica > /dev/null 2>&1; rc=$?
verifica "applica con sorgente ibrido: rifiutato (3)" 3 "$rc"
esegui KEYCLOAK_PULIZIA_RUOLI=conferma SORGENTE_PERMESSI=db bash "$SCRIPT" --applica > /dev/null 2>&1; rc=$?
verifica "applica senza backfill verificato: rifiutato (3)" 3 "$rc"
verifica "rifiuti: nulla eliminato" "no" "$([ -e "$S/chiamate" ] && echo si || echo no)"

esegui KEYCLOAK_PULIZIA_RUOLI=conferma SORGENTE_PERMESSI=db PULIZIA_BACKFILL_VERIFICATO=si bash "$SCRIPT" --applica > /dev/null 2>&1; rc=$?
verifica "applica: esce con 0" 0 "$rc"
verifica "applica: client, ruoli, permessi e policy eliminati" 0 "$(find "$S" -type f ! -name chiamate | wc -l | tr -d ' ')"
verifica "applica: 6 eliminazioni (2 v2, policy, client, 2 ruoli)" 6 "$(wc -l < "$S/chiamate" | tr -d ' ')"

esegui KEYCLOAK_PULIZIA_RUOLI=conferma SORGENTE_PERMESSI=db PULIZIA_BACKFILL_VERIFICATO=si bash "$SCRIPT" --applica > /dev/null 2>&1; rc=$?
verifica "seconda applicazione (idempotente): 0" 0 "$rc"
verifica "seconda applicazione: nessuna eliminazione in più" 6 "$(wc -l < "$S/chiamate" | tr -d ' ')"

[ "$fallimenti" -eq 0 ] && echo "Tutti i test superati." || { echo "$fallimenti test falliti."; exit 1; }
