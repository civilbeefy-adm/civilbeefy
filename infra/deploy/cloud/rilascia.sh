#!/usr/bin/env bash
# Rilascio senza interruzioni di api e web (ADR 0036, voce 3.2).
#
# Per ogni servizio: avvia accanto a quello in funzione una replica con l'immagine nuova, aspetta che
# sia sana (healthcheck del compose) e solo allora ferma e rimuove la vecchia. Se la nuova non diventa
# sana viene tolta e quella vecchia resta in funzione: il servizio non si interrompe.
# Caddy raggiunge il servizio per nome: Docker restituisce l'indirizzo di entrambe le repliche e il
# nuovo tentativo di connessione (lb_try_duration, Caddyfile) copre il passaggio.
#
# Uso, nella cartella dell'applicazione sulla macchina:   bash rilascia.sh [servizio ...]
# Senza argomenti: api web. Lo chiama il workflow Deploy dopo aver impostato IMAGE_TAG nel .env.
# Variabili: ATTESA_SANO (secondi di attesa della replica nuova, default 300),
#            ARRESTO_VECCHIA (secondi concessi alla vecchia per chiudere le richieste, default 40).

set -euo pipefail
cd "$(dirname "$0")"

attesa_sano="${ATTESA_SANO:-300}"
arresto="${ARRESTO_VECCHIA:-40}"
servizi=("$@")
[ "${#servizi[@]}" -gt 0 ] || servizi=(api web)

# Stato di un container: salute se ha un healthcheck, altrimenti stato di esecuzione.
stato() {
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2> /dev/null || echo assente
}

# Impronta della configurazione del servizio nel compose e in un container in funzione.
# Vuota se questa versione di Compose non sa calcolarla: in quel caso si sostituisce sempre.
impronta_compose() { docker compose config --hash "$1" 2> /dev/null | awk '{print $2}'; }
impronta_container() { docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$1" 2> /dev/null || true; }

# Il ruolo dell'applicazione e il database devono essere allineati al .env prima che parta
# una replica nuova (db-init è l'unico a farlo: gira e termina).
docker compose run --rm db-init

for servizio in "${servizi[@]}"; do
  mapfile -t vecchi < <(docker compose ps -q "$servizio")

  if [ "${#vecchi[@]}" -eq 0 ]; then
    echo "[$servizio] non in funzione: avvio normale."
    docker compose up -d --no-deps "$servizio"
    continue
  fi

  atteso=$(impronta_compose "$servizio")
  if [ -n "$atteso" ] && [ "${#vecchi[@]}" -eq 1 ] && [ "$(impronta_container "${vecchi[0]}")" = "$atteso" ]; then
    echo "[$servizio] già alla versione richiesta: niente da fare."
    continue
  fi

  echo "[$servizio] avvio la replica nuova accanto a quella in funzione."
  docker compose up -d --no-deps --no-recreate --scale "$servizio=$((${#vecchi[@]} + 1))" "$servizio"
  mapfile -t nuovi < <(comm -13 <(printf '%s\n' "${vecchi[@]}" | sort) <(docker compose ps -q "$servizio" | sort))
  if [ "${#nuovi[@]}" -eq 0 ]; then
    echo "::error::[$servizio] la replica nuova non è stata creata."
    exit 1
  fi

  # La replica nuova deve usare l'immagine che il compose richiede ora (IMAGE_TAG del .env): se è
  # un'altra, il rilascio installerebbe una versione diversa da quella voluta e va fermato.
  # `config --images <servizio>` elenca anche le immagini dei servizi da cui dipende (es. postgres per
  # api): non si prende la prima riga, si verifica che quella della replica sia tra quelle elencate.
  immagini_attese=$(docker compose config --images "$servizio" 2> /dev/null || true)
  immagine_nuova=$(docker inspect -f '{{.Config.Image}}' "${nuovi[0]}" 2> /dev/null || true)
  if [ -n "$immagini_attese" ] && ! grep -Fxq -- "$immagine_nuova" <<< "$immagini_attese"; then
    echo "::error::[$servizio] la replica nuova usa '$immagine_nuova', che non è tra le immagini richieste dal compose ($(tr '\n' ' ' <<< "$immagini_attese")): la tolgo e lascio quella in funzione."
    docker rm -f "${nuovi[@]}" > /dev/null
    exit 1
  fi

  sano=false
  fine=$((SECONDS + attesa_sano))
  while [ "$SECONDS" -lt "$fine" ]; do
    ok=true
    for id in "${nuovi[@]}"; do
      case "$(stato "$id")" in
        healthy | running) ;;
        starting) ok=false ;;
        *)
          # unhealthy, exited, assente: inutile aspettare.
          echo "::error::[$servizio] la replica nuova è '$(stato "$id")': la tolgo e lascio quella in funzione."
          docker logs --tail=60 "${nuovi[0]}" 2>&1 || true
          docker rm -f "${nuovi[@]}" > /dev/null
          exit 1
          ;;
      esac
    done
    if $ok; then sano=true; break; fi
    sleep 3
  done
  if ! $sano; then
    echo "::error::[$servizio] la replica nuova non è diventata sana in ${attesa_sano}s: la tolgo e lascio quella in funzione."
    docker logs --tail=60 "${nuovi[0]}" 2>&1 || true
    docker rm -f "${nuovi[@]}" > /dev/null
    exit 1
  fi

  echo "[$servizio] replica nuova sana: fermo quella vecchia."
  docker stop -t "$arresto" "${vecchi[@]}" > /dev/null
  docker rm "${vecchi[@]}" > /dev/null
  echo "[$servizio] rilascio completato."
done
