#!/bin/bash
# Pulizia OPT-IN dei ruoli nel provider di identità (ADR 0035, voce 2.10). Non fa parte di
# keycloak-setup e non viene mai eseguita dal Deploy: parte solo dal servizio compose
# "keycloak-pulizia" (profilo "pulizia"), lanciato da infra/keycloak/setup/pulizia-ruoli.sh.
#
# Cosa elimina (SOLO con --applica, e solo se la conferma e i controlli sono tutti soddisfatti):
#   - il client "civil-beefy-ruoli" con i ruoli compositi delle aziende (ADR 0025);
#   - i ruoli-permesso del realm (<area>:<azione>, quelli elencati nel realm versionato);
#   - dal service account della console: i permessi v2 "sa-ruoli-client" e "sa-ruoli-composizione"
#     (cioè map-role / map-role-composite) e la policy "sa-console" che li serviva.
# Non tocca: utenti, ruoli base (admin, operator, viewer), il client del service account e i suoi
# ruoli di gestione utenti, adminPermissionsEnabled. L'eliminazione in Keycloak è IRREVERSIBILE.
#
# Modi:  --lista (predefinito, anteprima: solo nomi e conteggi)  |  --applica
# Per --applica servono tutte e tre le variabili, che il wrapper imposta dopo i suoi controlli:
#   KEYCLOAK_PULIZIA_RUOLI=conferma   conferma esplicita di chi lancia la pulizia
#   SORGENTE_PERMESSI=db              la sorgente attiva dell'API (letta dal .env e dal container)
#   PULIZIA_BACKFILL_VERIFICATO=si    backfill verificato per ogni azienda con ruoli nel provider
# Idempotente: ogni passo controlla se l'elemento esiste ancora.
#
# Uscita per il wrapper: righe «AZIENDA<TAB><slug><TAB><n>» e «RUOLO<TAB><slug><TAB><nome>».
set -uo pipefail

KC="${KCADM:-/opt/keycloak/bin/kcadm.sh}"
CFG="${KCADM_CONFIG:-/tmp/kcadm-pulizia.config}"
SERVER="${KC_SERVER:-http://keycloak:8080/sso}"
REALM=civil-beefy
CLIENT=civil-beefy-platform-admin
RUOLI_CLIENT=civil-beefy-ruoli
REALM_JSON="${REALM_JSON:-/realm/civil-beefy-realm.json}"
TENTATIVI="${TENTATIVI_ACCESSO:-12}"

modo=lista
case "${1:-}" in
  ""|--lista) modo=lista ;;
  --applica) modo=applica ;;
  *) echo "Uso: $0 [--lista|--applica]" >&2; exit 2 ;;
esac

if [ "$modo" = applica ]; then
  rifiuto=""
  [ "${KEYCLOAK_PULIZIA_RUOLI:-}" = conferma ] || rifiuto="manca KEYCLOAK_PULIZIA_RUOLI=conferma"
  [ "${SORGENTE_PERMESSI:-}" = db ] || rifiuto="SORGENTE_PERMESSI non è «db»"
  [ "${PULIZIA_BACKFILL_VERIFICATO:-}" = si ] || rifiuto="backfill non verificato (usa pulizia-ruoli.sh)"
  if [ -n "$rifiuto" ]; then
    echo "RIFIUTO: $rifiuto. Non è stato eliminato nulla." >&2
    exit 3
  fi
fi

logged=false
for _ in $(seq 1 "$TENTATIVI"); do
  if "$KC" config credentials --config "$CFG" --server "$SERVER" --realm master \
       --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD" > /dev/null 2>&1; then
    logged=true
    break
  fi
  sleep "${ATTESA_ACCESSO:-5}"
done
if [ "$logged" != true ]; then
  echo "ERRORE: accesso amministrativo a Keycloak non riuscito (KEYCLOAK_ADMIN nel .env)." >&2
  exit 1
fi
trap 'rm -f "$CFG"' EXIT

# Elenco di ciò che esiste ora ------------------------------------------------------------------
ruoli_id=$("$KC" get clients --config "$CFG" -r "$REALM" -q clientId="$RUOLI_CLIENT" --fields id --format csv --noquotes 2> /dev/null | head -n 1)
compositi=()
if [ -n "$ruoli_id" ]; then
  while IFS= read -r nome; do
    [ -n "$nome" ] && compositi+=("$nome")
  done < <("$KC" get "clients/$ruoli_id/roles" --config "$CFG" -r "$REALM" --fields name --format csv --noquotes 2> /dev/null)
fi

permessi=()
if [ -r "$REALM_JSON" ]; then
  while IFS= read -r perm; do
    if "$KC" get "roles/$perm" --config "$CFG" -r "$REALM" --fields name > /dev/null 2>&1; then
      permessi+=("$perm")
    fi
  done < <(grep -o '"name": *"[a-z][a-z0-9-]*:[a-z][a-z0-9-]*"' "$REALM_JSON" | sed 's/.*: *"\(.*\)"/\1/' | sort -u)
else
  echo "ERRORE: $REALM_JSON non leggibile: i ruoli-permesso non si possono elencare." >&2
  exit 1
fi

perm_client=$("$KC" get clients --config "$CFG" -r "$REALM" -q clientId=admin-permissions --fields id --format csv --noquotes 2> /dev/null | head -n 1)
AUTHZ="clients/$perm_client/authz/resource-server"
v2=()
if [ -n "$perm_client" ]; then
  for nome in sa-ruoli-client sa-ruoli-composizione; do
    pid=$("$KC" get "$AUTHZ/permission" --config "$CFG" -r "$REALM" -q name="$nome" --fields id --format csv --noquotes 2> /dev/null | head -n 1)
    [ -n "$pid" ] && v2+=("$nome:$pid")
  done
fi
policy_id=""
if [ -n "$perm_client" ]; then
  policy_id=$("$KC" get "$AUTHZ/policy" --config "$CFG" -r "$REALM" -q name=sa-console --fields id --format csv --noquotes 2> /dev/null | head -n 1)
fi

# Anteprima: solo nomi di sistema e conteggi, mai dati degli utenti -------------------------------
echo "== Anteprima della pulizia dei ruoli in Keycloak (realm $REALM) =="
if [ -n "$ruoli_id" ]; then
  echo "Client $RUOLI_CLIENT: presente, ${#compositi[@]} ruoli compositi delle aziende."
  if [ "${#compositi[@]}" -gt 0 ]; then
    printf '%s\n' "${compositi[@]}" | cut -d. -f1 | sort | uniq -c | while read -r n slug; do
      printf 'AZIENDA\t%s\t%s\n' "$slug" "$n"
    done
    for nome in "${compositi[@]}"; do
      printf 'RUOLO\t%s\t%s\n' "${nome%%.*}" "${nome#*.}"
    done
  fi
else
  echo "Client $RUOLI_CLIENT: assente."
fi
echo "Ruoli-permesso del realm: ${#permessi[@]}."
echo "Permessi v2 del service account ($CLIENT): ${#v2[@]} (sa-ruoli-client, sa-ruoli-composizione); policy sa-console: $([ -n "$policy_id" ] && echo presente || echo assente)."

if [ "$modo" = lista ]; then
  echo "Anteprima: non è stato eliminato nulla."
  exit 0
fi

# Eliminazione (irreversibile) ------------------------------------------------------------------
errori=0
for voce in "${v2[@]}"; do
  if "$KC" delete "$AUTHZ/permission/${voce#*:}" --config "$CFG" -r "$REALM" > /dev/null 2>&1; then
    echo "Eliminato il permesso v2 ${voce%%:*}."
  else
    echo "ERRORE: permesso v2 ${voce%%:*} non eliminato." >&2; errori=$((errori + 1))
  fi
done
if [ -n "$policy_id" ]; then
  if "$KC" delete "$AUTHZ/policy/$policy_id" --config "$CFG" -r "$REALM" > /dev/null 2>&1; then
    echo "Eliminata la policy sa-console."
  else
    echo "ERRORE: policy sa-console non eliminata (ancora usata da altri permessi?)." >&2; errori=$((errori + 1))
  fi
fi
if [ -n "$ruoli_id" ]; then
  if "$KC" delete "clients/$ruoli_id" --config "$CFG" -r "$REALM" > /dev/null 2>&1; then
    echo "Eliminato il client $RUOLI_CLIENT (con i suoi ${#compositi[@]} ruoli)."
  else
    echo "ERRORE: client $RUOLI_CLIENT non eliminato." >&2; errori=$((errori + 1))
  fi
fi
for perm in "${permessi[@]}"; do
  if "$KC" delete "roles/$perm" --config "$CFG" -r "$REALM" > /dev/null 2>&1; then
    echo "Eliminato il ruolo-permesso $perm."
  else
    echo "ERRORE: ruolo-permesso $perm non eliminato." >&2; errori=$((errori + 1))
  fi
done

if [ "$errori" -gt 0 ]; then
  echo "Pulizia incompleta: $errori errori. Si può rilanciare (idempotente)." >&2
  exit 1
fi
echo "Pulizia completata."
echo "Nota: finché non è rimosso il codice (voce 2.11) il prossimo avvio di keycloak-setup ricrea client e ruoli-permesso (vuoti): è innocuo con SORGENTE_PERMESSI=db."
