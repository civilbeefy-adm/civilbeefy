# ADR 0036 — Rilascio senza interruzioni su Docker Compose

- **Stato**: proposta (da accettare prima della voce 3.1 della roadmap)
- **Data**: 2026-12-04

## Contesto
Il job `deploy` di `deploy.yml` esegue `docker compose pull` e `docker compose up -d`. Compose **ferma il
container vecchio e ne crea uno nuovo**: durante l'avvio di Spring Boot e delle migrazioni Flyway l'API non
risponde (di solito 20–60 secondi); se realm o tema cambiano, anche Keycloak viene riavviato e per qualche
decina di secondi nessuno può accedere o rinnovare il token. Inoltre:

- nel compose ha un `healthcheck` solo il database; il controllo finale del deploy è un `curl` su `/api/health`;
- **non c'è rollback**: se la versione nuova non parte, quella vecchia è già stata sostituita;
- il client offline (outbox, sincronizzazione) ritenta le scritture, quindi l'utente se ne accorge poco, ma
  le richieste online e il login falliscono.

Si è valutato il passaggio a Kubernetes (k3s sulla stessa macchina da 4 vCPU e 8 GB). Su un solo nodo darebbe
il rolling update ma non l'alta disponibilità, e richiederebbe di riscrivere deploy, ingresso (Caddy → ingress
e cert-manager), segreti e storage di PostgreSQL. Il vantaggio che serve oggi si ottiene con molto meno.

## Decisione
1. **Si resta su Docker Compose** su un solo server. Kubernetes (k3s) si rivaluta solo con più nodi, requisiti
   di alta disponibilità contrattuali o ambienti effimeri per branch: in quel caso con un nuovo ADR.
2. **Healthcheck** su `api` (`/api/health`), `web` e `keycloak` nel compose. `depends_on` usa
   `condition: service_healthy` dove un servizio ne richiede un altro.
3. **Rilascio blu/verde per `api` e `web`**: lo script `infra/deploy/cloud/rilascia.sh` porta il servizio a due
   repliche con la nuova immagine (`up -d --scale <servizio>=2 --no-recreate`), aspetta che la nuova sia
   *healthy*, poi ferma e rimuove la vecchia. Caddy instrada solo verso repliche sane (upstream dinamici sul
   nome del servizio, controllo di salute e `lb_try_duration` per ritentare invece di rispondere 502). La
   vecchia replica resta in funzione finché la nuova non è sana: una versione che non parte **non toglie
   il servizio**.
4. **Rollback del deploy**: prima di cambiare `IMAGE_TAG` il workflow ne salva il valore precedente. Se il
   rilascio o la verifica finale falliscono, rimette il tag precedente e rilancia lo script. Il rollback
   riguarda le immagini, non il database.
5. **Migrazioni compatibili con la versione precedente (espandi/contrai)**: durante il rilascio la vecchia e la
   nuova API girano insieme sullo stesso database. Una migrazione non può quindi rompere la versione N-1:
   niente `DROP`/`RENAME` di colonne e tabelle usate, niente colonne `NOT NULL` senza default. Una rimozione si
   fa in due rilasci (prima il codice smette di usarla, poi la migrazione la toglie). Si aggiunge un
   controllo automatico sulle istruzioni distruttive nelle nuove migrazioni (esclusione esplicita con un
   commento `-- rilascio-sicuro: <motivo>`).
6. **Keycloak**: resta un'istanza sola, quindi non si evita l'interruzione di login e rinnovo token quando
   realm o tema cambiano. Si riduce al minimo: riavvio solo se l'impronta cambia (già così) e deploy di quei
   rilasci fuori orario. L'API continua a validare i token già emessi con le chiavi in cache (JWK).
7. **Database**: il deploy non lo ricrea e non lo tocca. Un suo aggiornamento di versione maggiore è
   un'operazione pianificata a parte, con backup verificato.

## Conseguenze
- Durante il rilascio la RAM aumenta per qualche decina di secondi (due JVM dell'API): vanno controllati i
  limiti di memoria e la capacità della macchina prima di adottarlo.
- Lo script è l'unico punto che conosce la sequenza: `deploy.yml` lo chiama al posto di `up -d` per `api` e
  `web`; gli altri servizi restano gestiti da `up -d`.
- Le sessioni in corso non sono legate a un'istanza (token JWT senza stato lato server), quindi possono
  passare da una replica all'altra.
- Il rollback non annulla una migrazione già applicata: per questo vale la regola 5.
- Fuori scopo: monitoraggio e allarmi (metriche, log centralizzati); se ne parla in una voce a parte.
