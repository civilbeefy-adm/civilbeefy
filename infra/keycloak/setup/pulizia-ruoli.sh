#!/bin/bash
# Wrapper della pulizia opt-in dei ruoli in Keycloak (ADR 0035, voce 2.10). Si lancia A MANO sulla
# macchina, dalla cartella dell'installazione (quella del compose.yml e del .env):
#
#   bash keycloak/setup/pulizia-ruoli.sh                                    # anteprima + controlli
#   KEYCLOAK_PULIZIA_RUOLI=conferma bash keycloak/setup/pulizia-ruoli.sh --applica
#
# Rifiuta di partire (e non elimina nulla) se:
#   - SORGENTE_PERMESSI non è «db» nel .env oppure nel container api in esecuzione;
#   - un ruolo composito del provider non esiste nel database (tenant_roles, tipo custom) per la
#     stessa azienda: backfill non eseguito o ruolo in conflitto di nome;
#   - con --applica manca KEYCLOAK_PULIZIA_RUOLI=conferma.
# Non è mai eseguita dal Deploy. Variabili: COMPOSE (predefinito «docker compose»; con Podman
# «podman compose»), ENV_FILE (predefinito .env).
set -uo pipefail

COMPOSE="${COMPOSE:-docker compose}"
ENV_FILE="${ENV_FILE:-.env}"
modo="${1:---lista}"
case "$modo" in --lista|--applica) ;; *) echo "Uso: $0 [--lista|--applica]" >&2; exit 2 ;; esac

valore_env() { grep -E "^$1=" "$ENV_FILE" 2> /dev/null | tail -n 1 | cut -d= -f2- | tr -d "\"'" ; }

[ -r "$ENV_FILE" ] || { echo "RIFIUTO: $ENV_FILE non trovato: lancia lo script dalla cartella dell'installazione." >&2; exit 3; }

sorgente_env=$(valore_env SORGENTE_PERMESSI)
if [ "$sorgente_env" != db ]; then
  echo "RIFIUTO: SORGENTE_PERMESSI nel $ENV_FILE è «${sorgente_env:-ibrido (predefinito)}», non «db». Attiva prima la sorgente db." >&2
  exit 3
fi
# $COMPOSE va diviso in parole di proposito (es. «docker compose»).
# shellcheck disable=SC2086
sorgente_api=$($COMPOSE exec -T api printenv SORGENTE_PERMESSI 2> /dev/null | tr -d '\r\n')
if [ "$sorgente_api" != db ]; then
  echo "RIFIUTO: il container api in esecuzione ha SORGENTE_PERMESSI=«${sorgente_api:-non raggiungibile}»: riavvialo con «up -d api» dopo aver impostato db." >&2
  exit 3
fi

if [ "$modo" = --applica ] && [ "${KEYCLOAK_PULIZIA_RUOLI:-}" != conferma ]; then
  echo "RIFIUTO: per eliminare serve KEYCLOAK_PULIZIA_RUOLI=conferma (l'eliminazione in Keycloak è irreversibile)." >&2
  exit 3
fi

# Anteprima (sempre, anche prima di applicare): elenca ciò che c'è e le aziende con ruoli compositi.
# shellcheck disable=SC2086
errfile=$(mktemp)
trap 'rm -f "$errfile"' EXIT
anteprima=$($COMPOSE --profile pulizia run --rm -T keycloak-pulizia --lista 2> "$errfile")
stato=$?
echo "$anteprima" | grep -Ev '^(AZIENDA|RUOLO)'
if [ "$stato" -ne 0 ]; then
  cat "$errfile" >&2
  echo "RIFIUTO: l'anteprima non è riuscita." >&2
  exit 1
fi

# Backfill: ogni ruolo composito di un'azienda deve esistere nel database come ruolo personalizzato
# della stessa azienda (è ciò che il backfill copia; vale anche se il backfill non ha cambiato nulla
# perché i ruoli c'erano già). Le assegnazioni degli utenti si verificano con la metrica
# civilbeefy.permessi.differenze a zero, prima di passare a db.
mancanti=()
while IFS=$'\t' read -r _ slug nome; do
  [ -z "$slug" ] && continue
  if ! [[ "$slug" =~ ^[a-z0-9-]+$ ]] || ! [[ "$nome" =~ ^[a-z0-9-]{2,40}$ ]]; then
    mancanti+=("$slug (nome di ruolo non valido o in conflitto: da rinominare)")
    continue
  fi
  # shellcheck disable=SC2086
  trovato=$($COMPOSE exec -T db sh -c 'psql -X -At -U "$POSTGRES_USER" civil_beefy' <<SQL 2> /dev/null
SELECT count(*) FROM tenant_roles r JOIN tenants t ON t.id = r.tenant_id
 WHERE t.slug = '$slug' AND r.kind = 'custom' AND r.code = '$nome';
SQL
)
  trovato="${trovato//[[:space:]]/}"
  if ! [[ "$trovato" =~ ^[0-9]+$ ]] || [ "$trovato" -eq 0 ]; then
    mancanti+=("$slug.$nome")
  fi
done < <(echo "$anteprima" | grep '^RUOLO')

if [ "${#mancanti[@]}" -gt 0 ]; then
  echo "RIFIUTO: ruoli non presenti nel database (backfill non eseguito?): ${mancanti[*]}. Eseguilo dalla console (scheda Ruoli) e rilancia." >&2
  exit 3
fi
echo "Controlli superati: sorgente db attiva, backfill eseguito per tutte le aziende con ruoli nel provider."

if [ "$modo" = --lista ]; then
  echo "Per eliminare: KEYCLOAK_PULIZIA_RUOLI=conferma bash keycloak/setup/pulizia-ruoli.sh --applica"
  exit 0
fi

# shellcheck disable=SC2086
$COMPOSE --profile pulizia run --rm -T \
  -e KEYCLOAK_PULIZIA_RUOLI=conferma -e PULIZIA_BACKFILL_VERIFICATO=si keycloak-pulizia --applica
