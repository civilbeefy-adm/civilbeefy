#!/bin/bash
# Allinea Keycloak alla configurazione di prodotto anche nelle installazioni già esistenti
# (il realm si importa solo la prima volta). Idempotente; eseguito dal servizio compose
# "keycloak-setup" a ogni avvio dei servizi.
#
#   - client di servizio "civil-beefy-platform-admin" nel realm civil-beefy, con il segreto del .env
#     (PLATFORM_KEYCLOAK_CLIENT_SECRET) e solo i permessi di gestione utenti (ADR 0010);
#     ruoli e permessi non stanno in Keycloak ma nel database (ADR 0035);
#   - passkey facoltativa nel realm civil-beefy (voce 5.14, ADR 0026): policy WebAuthn Passwordless con
#     passkey attive; il realm piattaforma non si tocca;
#   - email come nome di accesso nel realm civil-beefy (ADR 0045): lo stesso nome e cognome può esistere in più
#     aziende, l'unicità sta sull'email;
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

ROLES=(view-users query-users manage-users)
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

# --- Email come nome di accesso (ADR 0045) --------------------------------------------------------
# Lo username di Keycloak è unico per realm: con l'email come username due aziende possono avere un
# «mario.rossi» ciascuna. Gli utenti già creati restano com'erano (si accede anche con la loro email).
printf '{"registrationEmailAsUsername": true}' |
  "$KC" update realms/civil-beefy --config "$CFG" -f - > /dev/null
if [ "${PIPESTATUS[1]}" -eq 0 ]; then
  echo "Email come nome di accesso attiva nel realm civil-beefy."
else
  echo "ATTENZIONE: «email come username» non applicata al realm civil-beefy (aggiornamento rifiutato da Keycloak)." >&2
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
