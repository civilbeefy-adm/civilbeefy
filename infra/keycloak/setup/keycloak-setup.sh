#!/bin/bash
# Allinea Keycloak alla configurazione di prodotto anche nelle installazioni già esistenti
# (il realm si importa solo la prima volta). Idempotente; eseguito dal servizio compose
# "keycloak-setup" a ogni avvio dei servizi.
#
#   - client di servizio "civil-beefy-platform-admin" nel realm civil-beefy, con il segreto del .env
#     (PLATFORM_KEYCLOAK_CLIENT_SECRET) e solo i permessi di gestione utenti (ADR 0010) più query-clients
#     (cerca il client dei ruoli: con i permessi v2 vede solo quello);
#   - ruoli personalizzati delle aziende (ADR 0025): ruoli-permesso del realm, client "civil-beefy-ruoli"
#     e permessi amministrativi fini (v2) con cui il service account gestisce SOLO quel client;
#   - passkey facoltativa nel realm civil-beefy (voce 5.14, ADR 0026): policy WebAuthn Passwordless con
#     passkey attive; il realm piattaforma non si tocca;
#   - verifica che il realm "piattaforma" esista (lo importa Keycloak all'avvio, --import-realm).
#
# Usa l'amministratore di Keycloak del .env (KEYCLOAK_ADMIN / KEYCLOAK_ADMIN_PASSWORD). Se non è
# più valido, segnala cosa fare a mano ed esce senza errori: l'applicazione funziona comunque.
set -uo pipefail

KC="${KCADM:-/opt/keycloak/bin/kcadm.sh}"
CFG=/tmp/kcadm.config
SERVER="${KC_SERVER:-http://keycloak:8080/sso}"
CLIENT=civil-beefy-platform-admin

if [ -z "${PLATFORM_KEYCLOAK_CLIENT_SECRET:-}" ]; then
  echo "PLATFORM_KEYCLOAK_CLIENT_SECRET mancante nel .env: lancia il workflow Prepara server." >&2
  exit 0
fi

echo "Attendo Keycloak su $SERVER…"
logged=false
for _ in $(seq 1 60); do
  if "$KC" config credentials --config "$CFG" --server "$SERVER" --realm master \
       --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD" > /dev/null 2>&1; then
    logged=true
    break
  fi
  sleep 5
done
if [ "$logged" != true ]; then
  echo "ATTENZIONE: accesso amministrativo a Keycloak non riuscito (KEYCLOAK_ADMIN nel .env)." >&2
  echo "Il client $CLIENT va creato a mano: docs/console-piattaforma.md, «Installazioni esistenti»." >&2
  exit 0
fi

id=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId="$CLIENT" --fields id --format csv --noquotes 2> /dev/null | head -n 1)
if [ -z "$id" ]; then
  echo "Creo il client $CLIENT nel realm civil-beefy."
  "$KC" create clients --config "$CFG" -r civil-beefy -f - > /dev/null <<JSON
{
  "clientId": "$CLIENT",
  "name": "Civil Beefy · servizio della console di piattaforma",
  "enabled": true,
  "publicClient": false,
  "clientAuthenticatorType": "client-secret",
  "protocol": "openid-connect",
  "standardFlowEnabled": false,
  "implicitFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": true,
  "frontchannelLogout": false,
  "fullScopeAllowed": false,
  "defaultClientScopes": ["basic", "roles"]
}
JSON
  id=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId="$CLIENT" --fields id --format csv --noquotes | head -n 1)
fi

# Il segreto passa da stdin (non dalla riga di comando) ed è sempre quello del .env.
printf '{"secret": "%s", "serviceAccountsEnabled": true, "publicClient": false}' "$PLATFORM_KEYCLOAK_CLIENT_SECRET" |
  "$KC" update "clients/$id" --config "$CFG" -r civil-beefy -f - > /dev/null

ROLES=(view-users query-users manage-users query-clients)
# Ruoli del service account: solo gestione utenti del realm delle aziende.
role_args=()
for role in "${ROLES[@]}"; do role_args+=(--rolename "$role"); done
"$KC" add-roles --config "$CFG" -r civil-beefy --uusername "service-account-$CLIENT" \
  --cclientid realm-management "${role_args[@]}" > /dev/null

# Gli stessi ruoli nel token (scope del client: niente "full scope").
rm_id=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId=realm-management --fields id --format csv --noquotes | head -n 1)
roles_json=$(for role in "${ROLES[@]}"; do "$KC" get "clients/$rm_id/roles/$role" --config "$CFG" -r civil-beefy; done |
  tr -d '\n' | sed 's/}[[:space:]]*{/},{/g')
printf '[%s]' "$roles_json" |
  "$KC" create "clients/$id/scope-mappings/clients/$rm_id" --config "$CFG" -r civil-beefy -f - > /dev/null

# Keycloak 26.8.2+: le Admin REST API accettano solo token con lo scope kc-admin-api.
# (l'immagine di Keycloak non ha awk: solo bash)
scope_id=""
while IFS=, read -r sid sname; do
  if [ "$sname" = "kc-admin-api" ]; then scope_id="$sid"; fi
done < <("$KC" get client-scopes --config "$CFG" -r civil-beefy --fields id,name --format csv --noquotes)
if [ -n "$scope_id" ]; then
  "$KC" update "clients/$id/default-client-scopes/$scope_id" --config "$CFG" -r civil-beefy > /dev/null
fi
echo "Client $CLIENT pronto (solo gestione utenti del realm civil-beefy)."

# --- Ruoli personalizzati delle aziende (ADR 0025) --------------------------------------------------
# Ruoli compositi nel client dedicato "civil-beefy-ruoli", non nel realm: i permessi amministrativi
# fini (v2) non permettono di creare ruoli del realm né di limitarsi a un prefisso, ma permettono di
# gestire UN client. Il service account non può quindi toccare gli altri client né il realm.
RUOLI_CLIENT=civil-beefy-ruoli
REALM_JSON="${REALM_JSON:-/realm/civil-beefy-realm.json}"

# 1) Un ruolo del realm per ogni permesso (stesso codice dell'enum Permesso), anche nelle
#    installazioni esistenti: i codici sono i nomi del realm col formato <area>:<azione>.
if [ -r "$REALM_JSON" ]; then
  for perm in $(grep -o '"name": *"[a-z-]*:[a-z]*"' "$REALM_JSON" | sed 's/.*: *"\(.*\)"/\1/' | sort -u); do
    if ! "$KC" get "roles/$perm" --config "$CFG" -r civil-beefy --fields name > /dev/null 2>&1; then
      printf '{"name": "%s", "description": "Permesso applicativo: concesso ai ruoli personalizzati delle aziende (ADR 0025)"}' "$perm" |
        "$KC" create roles --config "$CFG" -r civil-beefy -f - > /dev/null
    fi
  done
else
  echo "ATTENZIONE: $REALM_JSON non leggibile: i ruoli-permesso non sono stati verificati." >&2
fi

# 2) Permessi amministrativi fini (v2) e client dei ruoli.
printf '{"adminPermissionsEnabled": true}' | "$KC" update realms/civil-beefy --config "$CFG" -f - > /dev/null
ruoli_id=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId="$RUOLI_CLIENT" --fields id --format csv --noquotes | head -n 1)
if [ -z "$ruoli_id" ]; then
  echo "Creo il client $RUOLI_CLIENT."
  "$KC" create clients --config "$CFG" -r civil-beefy -f - > /dev/null <<JSON
{
  "clientId": "$RUOLI_CLIENT",
  "name": "Civil Beefy · contenitore dei ruoli personalizzati",
  "enabled": true,
  "bearerOnly": true,
  "publicClient": false,
  "standardFlowEnabled": false,
  "implicitFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": false,
  "fullScopeAllowed": false
}
JSON
  ruoli_id=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId="$RUOLI_CLIENT" --fields id --format csv --noquotes | head -n 1)
fi
perm_client=$("$KC" get clients --config "$CFG" -r civil-beefy -q clientId=admin-permissions --fields id --format csv --noquotes | head -n 1)
sa_user=$("$KC" get users --config "$CFG" -r civil-beefy -q username="service-account-$CLIENT" --fields id --format csv --noquotes | head -n 1)
if [ -n "$perm_client" ] && [ -n "$sa_user" ] && [ -n "$ruoli_id" ]; then
  AUTHZ="clients/$perm_client/authz/resource-server"
  policy=$("$KC" get "$AUTHZ/policy" --config "$CFG" -r civil-beefy -q name=sa-console --fields id --format csv --noquotes | head -n 1)
  if [ -z "$policy" ]; then
    printf '{"name": "sa-console", "type": "user", "logic": "POSITIVE", "users": ["%s"]}' "$sa_user" |
      "$KC" create "$AUTHZ/policy/user" --config "$CFG" -r civil-beefy -f - > /dev/null
    policy=$("$KC" get "$AUTHZ/policy" --config "$CFG" -r civil-beefy -q name=sa-console --fields id --format csv --noquotes | head -n 1)
  fi
  # Un solo client (quello dei ruoli)…
  if [ -z "$("$KC" get "$AUTHZ/permission" --config "$CFG" -r civil-beefy -q name=sa-ruoli-client --fields id --format csv --noquotes | head -n 1)" ]; then
    printf '{"name": "sa-ruoli-client", "type": "scope", "logic": "POSITIVE", "decisionStrategy": "UNANIMOUS", "resourceType": "Clients", "resources": ["%s"], "scopes": ["manage", "view"], "policies": ["%s"]}' "$ruoli_id" "$policy" |
      "$KC" create "$AUTHZ/permission/scope" --config "$CFG" -r civil-beefy -f - > /dev/null
  fi
  # …e composizione dei ruoli con i ruoli del realm (nessuna creazione o modifica di ruoli del realm).
  if [ -z "$("$KC" get "$AUTHZ/permission" --config "$CFG" -r civil-beefy -q name=sa-ruoli-composizione --fields id --format csv --noquotes | head -n 1)" ]; then
    printf '{"name": "sa-ruoli-composizione", "type": "scope", "logic": "POSITIVE", "decisionStrategy": "UNANIMOUS", "resourceType": "Roles", "scopes": ["map-role", "map-role-composite"], "policies": ["%s"]}' "$policy" |
      "$KC" create "$AUTHZ/permission/scope" --config "$CFG" -r civil-beefy -f - > /dev/null
  fi
  echo "Ruoli personalizzati pronti (client $RUOLI_CLIENT, permessi v2 del service account)."
else
  echo "ATTENZIONE: permessi v2 dei ruoli personalizzati non configurati (client admin-permissions o service account assenti)." >&2
fi

# --- Passkey facoltativa (voce 5.14) ----------------------------------------------------------------
# Solo nel realm dei dipendenti: la policy WebAuthn Passwordless con le passkey attive aggiunge alla
# pagina di accesso la conditional UI e il pulsante «Accedi con Passkey», accanto alla password
# (il flusso browser è quello di default, non cambia). La registrazione è volontaria (console account,
# «Accesso e sicurezza»): nessuna azione richiesta. RP ID vuoto = dominio pubblico di Keycloak.
# Il realm «piattaforma» non si tocca: password + OTP obbligatoria (ADR 0010).
printf '{"webAuthnPolicyPasswordlessRpEntityName": "Civil Beefy", "webAuthnPolicyPasswordlessPasskeysEnabled": true, "webAuthnPolicyPasswordlessUserVerificationRequirement": "required", "webAuthnPolicyPasswordlessRequireResidentKey": "Yes", "webAuthnPolicyPasswordlessResidentKey": "required"}' |
  "$KC" update realms/civil-beefy --config "$CFG" -f - > /dev/null
if [ "${PIPESTATUS[1]}" -eq 0 ]; then
  echo "Passkey facoltativa attiva nel realm civil-beefy."
else
  echo "ATTENZIONE: policy delle passkey non applicata al realm civil-beefy (aggiornamento rifiutato da Keycloak)." >&2
fi

# Aspetto delle pagine di accesso: tema di prodotto e nome (configurazione di prodotto, come nei
# realm versionati). Nome, logo e colori del cliente li applica il tema da /config.json.
for realm in civil-beefy piattaforma; do
  if "$KC" get "realms/$realm" --config "$CFG" --fields realm > /dev/null 2>&1; then
    name="Civil Beefy"
    if [ "$realm" = piattaforma ]; then name="Civil Beefy · amministrazione"; fi
    printf '{"loginTheme": "civil-beefy", "displayName": "%s", "displayNameHtml": "<div class=\\"kc-logo-text\\"><span>%s</span></div>"}' "$name" "$name" |
      "$KC" update "realms/$realm" --config "$CFG" -f - > /dev/null
  fi
done
echo "Pagine di accesso: tema civil-beefy."

if "$KC" get realms/piattaforma --config "$CFG" --fields realm > /dev/null 2>&1; then
  echo "Realm piattaforma presente."
else
  echo "ATTENZIONE: realm piattaforma assente: riavvia Keycloak (docker compose restart keycloak) per importarlo." >&2
fi

# 4) Posta del realm (voce 5.4): l'invito agli utenti e «Password dimenticata?» spediscono email da
#    Keycloak. Stesso server delle notifiche (SMTP_*) e stesso mittente (MAIL_FROM, «Nome <indirizzo>»).
#    Senza SMTP_HOST non si tocca nulla: l'invito dell'API risponde con un errore chiaro.
if [ -n "${SMTP_HOST:-}" ]; then
  mail_from="${MAIL_FROM:-Civil Beefy <noreply@localhost>}"
  from_addr=$(printf '%s' "$mail_from" | sed -n 's/.*<\(.*\)>.*/\1/p')
  from_name=$(printf '%s' "$mail_from" | sed -n 's/^\(.*[^ ]\) *<.*/\1/p')
  : "${from_addr:=$mail_from}"
  : "${from_name:=Civil Beefy}"
  json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
  auth=false
  creds=""
  if [ -n "${SMTP_USERNAME:-}" ]; then
    auth=true
    creds=$(printf ', "user": "%s", "password": "%s"' "$(json_escape "$SMTP_USERNAME")" "$(json_escape "${SMTP_PASSWORD:-}")")
  fi
  printf '{"smtpServer": {"host": "%s", "port": "%s", "from": "%s", "fromDisplayName": "%s", "auth": "%s", "starttls": "%s", "ssl": "false"%s}}' \
    "$(json_escape "$SMTP_HOST")" "${SMTP_PORT:-587}" "$(json_escape "$from_addr")" "$(json_escape "$from_name")" \
    "$auth" "${SMTP_STARTTLS:-true}" "$creds" |
    "$KC" update realms/civil-beefy --config "$CFG" -f - > /dev/null &&
    echo "SMTP del realm civil-beefy configurato ($SMTP_HOST)." ||
    echo "ATTENZIONE: configurazione SMTP del realm non riuscita: gli inviti agli utenti non partiranno." >&2
else
  echo "SMTP_HOST non impostato: Keycloak non può spedire email (inviti agli utenti, recupero password)." >&2
fi

rm -f "$CFG"
