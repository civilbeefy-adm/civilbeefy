# Installare Civil Beefy su un server cloud

Risultato: Civil Beefy raggiungibile da chiunque su `https://<tuo-dominio>`, con HTTPS automatico,
e rilasci con un clic da GitHub. Vale per qualsiasi fornitore cloud o VPS (Aruba, OVH, Hetzner…).

```
Internet ──HTTPS──▶ Caddy ──┬── /       ▶ web (Angular, nginx)
 (80/443)                   ├── /api/*  ▶ api (Spring Boot) ──┐
                            └── /sso/*  ▶ keycloak (login) ───┴──▶ PostgreSQL
```

Tutto gira su una sola macchina virtuale con Docker; i file sono in `infra/deploy/cloud/`.
Per un VPS preparato con il workflow **Prepara server** vedi anche [deploy-vps.md](deploy-vps.md).
Rilasci: a ogni merge su `main` il workflow **Release immagini** pubblica le immagini su GitHub
(GHCR); il workflow **Deploy**, avviato a mano, le installa sulla macchina.

## 0. Requisiti della macchina

- Ubuntu 24.04 (amd64 o arm64), almeno **2 CPU e 4 GB di RAM** (meglio 8), 50 GB di disco.
- Un **indirizzo IP pubblico fisso**: così non cambia se ricrei la macchina.
- Accesso SSH con chiave (il fornitore la genera o la carichi tu).

## 1. Creare la macchina virtuale

Dal pannello del fornitore cloud crea una macchina con i requisiti del passo 0, assegna l'IP
pubblico e annotalo.

## 2. Aprire le porte 80 e 443

Dal firewall del fornitore (security group, regole di rete…) apri in ingresso, da `0.0.0.0/0`:

| Protocollo | Porta di destinazione | Perché |
|------------|-----------------------|--------|
| TCP | 80 | certificati Let's Encrypt e reindirizzamento a HTTPS |
| TCP | 443 | Civil Beefy |
| UDP | 443 | HTTP/3 (facoltativo) |

Se la macchina ha un firewall proprio, apri le stesse porte anche lì (il workflow **Prepara
server** configura `ufw`; altrimenti, per esempio con `iptables`:
`sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT`, e così per la 80).

## 3. Un nome a dominio

Let's Encrypt rilascia i certificati solo a un nome a dominio, non a un IP.

- **Gratis**: [DuckDNS](https://www.duckdns.org): accedi, crea un sottodominio (es. `civilbeefy`)
  e inserisci l'IP pubblico → `civilbeefy.duckdns.org`.
- **Dominio tuo** (es. `civilbeefy.it`, pochi euro l'anno): record DNS **A** che punta all'IP
  (es. `app.civilbeefy.it`). Cloudflare gestisce il DNS gratis.

Verifica dal tuo PC: `nslookup <dominio>` deve restituire l'IP della macchina.

## 4. Preparare la macchina

> Con il workflow **Prepara server** ([deploy-vps.md](deploy-vps.md#6-prepara-server)) il
> passo è automatico; qui sotto c'è la procedura a mano.

Sempre collegato in SSH:

```bash
# Aggiornamenti di sicurezza automatici
sudo apt update && sudo apt -y upgrade
sudo apt -y install unattended-upgrades

# Docker Engine e Docker Compose (sul server Docker va benissimo: è la tua macchina)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Ricollegati (serve per il gruppo `docker`) e prepara la cartella dell'applicazione:

```bash
ssh -i <chiave-privata> ubuntu@<IP-pubblico>
sudo mkdir -p /opt/civilbeefy && sudo chown ubuntu:ubuntu /opt/civilbeefy
cd /opt/civilbeefy
nano .env
```

Incolla il contenuto di [`infra/deploy/cloud/.env.example`](../infra/deploy/cloud/.env.example) e
compila: `APP_DOMAIN` (il dominio del passo 3), `ACME_EMAIL` (la tua email) e le **quattro password**,
ognuna generata con:

```bash
openssl rand -base64 24
```

Proteggi il file: `chmod 600 .env`. Il `.env` resta solo sulla macchina: non va mai nel repository.

## 5. Collegare GitHub alla macchina

Il workflow **Deploy** entra nella macchina con una chiave SSH dedicata. Sul tuo PC:

```bash
ssh-keygen -t ed25519 -f civilbeefy-deploy -N "" -C "github-deploy"
```

Aggiungi la chiave **pubblica** alla macchina (in SSH):

```bash
echo "<contenuto di civilbeefy-deploy.pub>" >> ~/.ssh/authorized_keys
```

Leggi l'impronta della macchina, che GitHub userà per riconoscerla (dal tuo PC):

```bash
ssh-keyscan -t ed25519 <IP-pubblico>
```

Su GitHub: repository → **Settings → Environments → New environment** → `production`. Dentro:

| Tipo | Nome | Valore |
|------|------|--------|
| Secret | `CLOUD_SSH_HOST` | IP pubblico della macchina |
| Secret | `CLOUD_SSH_USER` | `ubuntu` |
| Secret | `CLOUD_SSH_PRIVATE_KEY` | contenuto **intero** del file `civilbeefy-deploy` (chiave privata) |
| Secret | `CLOUD_SSH_KNOWN_HOSTS` | la riga stampata da `ssh-keyscan` |
| Variable | `APP_DOMAIN` | il dominio, es. `civilbeefy.duckdns.org` |
| Variable | `CLOUD_APP_DIR` | facoltativa, default `/opt/civilbeefy` |

Se il piano GitHub lo consente (repository pubblico o Enterprise): in *Deployment protection rules*
attiva **Required reviewers** (te stesso), così ogni
installazione va approvata.

## 6. Il primo rilascio

1. Le immagini devono esistere: il workflow **Release immagini** parte a ogni merge su `main`
   (Actions → *Release immagini*: deve essere verde). La prima volta puoi avviarlo a mano.
2. **Actions → Deploy → Run workflow** (lascia vuoto il campo *commit* per installare l'ultima versione).
3. Il workflow copia la configurazione, scarica le immagini, avvia i servizi e verifica
   `https://<dominio>/api/health`. La prima volta Keycloak e i certificati richiedono 1–2 minuti.
4. Apri **`https://<dominio>`**: compare la pagina di accesso di Civil Beefy.

## 7. Primo accesso e utenti

Il realm di produzione **non ha utenti**: si creano in Keycloak. Guida completa (utenti, ruoli,
nuove aziende e licenze): [gestione-utenti-e-aziende.md](gestione-utenti-e-aziende.md). Prima di
aprire il servizio ad altri leggi anche [privacy-gdpr.md](privacy-gdpr.md) (contratti e informative;
link configurabili con `LEGAL_PRIVACY_URL` e `LEGAL_TERMS_URL` nel `.env`).

1. Apri `https://<dominio>/sso/admin` ed entra con `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` del `.env`.
2. **Amministratore definitivo**: nel realm *master* → *Users → Add user* (il tuo nome), password,
   *Role mapping → admin*. L'utente `admin` del `.env` **resta**: lo usa `keycloak-setup`, che crea anche i ruoli-permesso e il client dei ruoli personalizzati (ADR 0025; nessuna variabile nuova: legge il realm montato in `/realm`).
   Poi crea il tuo amministratore della piattaforma e usa la console:
   [console-piattaforma.md](console-piattaforma.md).
3. Passa al realm **civil-beefy** → *Users → Add user* per ogni persona:
   - username, email, nome e cognome;
   - **Attributes**: `tenant_id` = `00000000-0000-7000-8000-00000000de00` (l'azienda demo, attiva con
     `DEMO_ENABLED=true`);
   - **Role mapping**: `admin`, `operator` oppure `viewer`;
   - **Credentials**: password con *Temporary* attivo (al primo accesso la cambiano).
4. Facoltativo: *Realm settings → Email* con l'SMTP (vedi sotto), per il «Password dimenticata?».

Per più aziende clienti servirà un'area di amministrazione dei tenant (non ancora disponibile):
per ora ogni azienda richiede una riga in `tenants` e una licenza.

## Installazione pulita (go-live)

Per ripartire da zero, con database vuoto e **nessun utente** in Keycloak:

1. Actions → **Reinstalla da zero** → *Run workflow*, scrivendo il dominio (`APP_DOMAIN`) come
   conferma. Il workflow salva un dump in `backup/` sulla macchina, ferma i servizi, cancella il
   volume del database (app **e** Keycloak: aziende, licenze, utenti) e imposta
   `POSTGRES_USER=civil_beefy` e `DEMO_ENABLED=false` nel `.env`.
   Restano i certificati HTTPS, il `.env`, le immagini e gli allegati nel bucket S3 (da svuotare a mano se serve).
2. Actions → **Deploy** → *Run workflow*: PostgreSQL crea il database `civil_beefy`, Flyway applica
   le migrazioni e Keycloak reimporta i realm (senza utenti).
3. Passo 7: accedi a `/sso/admin` con `KEYCLOAK_ADMIN`, crea l'amministratore della piattaforma e
   da lì le aziende clienti.

## 8. Rilasci successivi e ritorno indietro

- **Nuova versione**: merge su `main` → attendi *Release immagini* verde → **Deploy → Run workflow**.
- **Tornare indietro**: **Deploy → Run workflow** con il commit precedente (40 caratteri, da
  *Commits* su GitHub). Le migrazioni del database non si annullano: un ritorno indietro va bene
  finché la versione precedente è compatibile con lo schema.
- La versione installata è `IMAGE_TAG` nel `.env` della macchina.
- **Senza interruzioni** ([ADR 0036](decisioni/0036-rilascio-senza-interruzioni.md)): per `api` e `web` il deploy
  esegue `rilascia.sh`, che avvia la replica con l'immagine nuova accanto a quella in funzione, aspetta lo
  stato *healthy* (fino a 5 minuti) e solo dopo ferma la vecchia. Se la nuova non parte viene tolta e la
  vecchia resta in funzione. Caddy ritenta la connessione fino a 10 secondi nel passaggio. Per qualche decina
  di secondi girano due API insieme: l'API ha `mem_limit` 1536 MB (cambiabile con `API_MEM_LIMIT` nel `.env`,
  facoltativa) e una JVM usa il 75% di quel limite. Keycloak e database restano riavviati con `up -d`, quindi
  accesso e rinnovo del token si interrompono solo quando cambiano realm o tema. A mano:
  `cd /opt/civilbeefy && bash rilascia.sh api web`.
- **Ripristino automatico** ([ADR 0036](decisioni/0036-rilascio-senza-interruzioni.md)): prima di
  aggiornare, il deploy salva in `.tag-precedente` la versione in funzione. Se l'aggiornamento o la
  verifica di `/api/health` falliscono, il passo *Ripristina la versione precedente* rimette le immagini
  di `api` e `web` di quella versione e aspetta che l'API sia sana; il workflow resta comunque rosso.
  Il database non si ripristina: vale la regola sulle migrazioni compatibili qui sopra.
- **Salute dei servizi**: `docker compose ps` mostra lo stato *healthy* di `api`, `web` e `keycloak`;
  Caddy parte solo quando `api` e `web` sono sani. Un'immagine che non parte fa fallire il deploy
  invece di restare in un riavvio continuo. (Finché non c'è il rilascio blu/verde, voce 3.2, durante
  l'aggiornamento resta una breve interruzione.)

### Sorgente dei permessi (`SORGENTE_PERMESSI`)

Da dove l'API legge i permessi degli utenti (ADR 0035): `claim` (solo dal token, come prima), `ibrido` (**predefinito**:
il token concede e il database è solo confrontato) o `db` (solo il database; il claim `roles` non concede più nulla).
Si cambia nel `.env` della macchina e si riavvia l'API; non serve una nuova release e si torna indietro allo stesso modo.

Sequenza per passare a `db`:

1. **Release → Deploy** della versione che contiene la sorgente `db` (resta `ibrido`).
2. **Backfill** dei ruoli: lo fa l'API da sola a ogni avvio, per tutte le aziende (riga `roles.backfill` in `platform_audit`,
   attore «Avvio automatico»). Dalla console resta possibile un'anteprima o un'applicazione per una sola azienda.
   Si disattiva con `civil-beefy.security.backfill-ruoli-avvio=false`.
3. Verifica: la metrica `civilbeefy.permessi.differenze` (lati `solo_token` e `solo_database`) deve essere a zero.
4. Nel `.env`: `SORGENTE_PERMESSI=db`, poi riavvia l'API (`docker compose up -d api`).
5. Controlla il log di avvio: nessun WARN «aziende senza titolare del ruolo di sistema» (gauge
   `civilbeefy.permessi.aziende_senza_titolare` a zero); se compare, assegna il ruolo dalla console. Ogni lettura
   fallita conta in `civilbeefy.permessi.letture_fallite` e l'utente non ottiene permessi (mai quelli di una cache scaduta).

Ritorno indietro: `SORGENTE_PERMESSI=ibrido` (o `claim`) e riavvio.

## 9. Email delle notifiche (facoltativo)

Servono un servizio SMTP e un mittente verificato. Gratuiti: **Brevo** (300 email al giorno) oppure
il servizio email del tuo fornitore cloud. Nel `.env` della macchina:

```
EMAIL_ENABLED=true
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USERNAME=<utente SMTP>
SMTP_PASSWORD=<chiave SMTP>
MAIL_FROM=Civil Beefy <noreply@tuodominio.it>
```

poi `docker compose up -d` nella cartella `/opt/civilbeefy`.

Le stesse variabili `SMTP_*` e `MAIL_FROM` servono anche a Keycloak: il servizio `keycloak-setup` le applica
al realm e da quel momento Civil Beefy spedisce gli **inviti agli utenti** (link per scegliere la password,
valido 72 ore) e il «Password dimenticata?». Senza `SMTP_HOST` gli inviti restano non inviati (errore
esplicito; ripiego: la console di piattaforma, con password provvisoria).

Facoltativo, indipendente da `EMAIL_ENABLED`: `HEALTH_ALERT_EMAIL=<tua email>` avvisa quando la
salute dell'app cambia stato ([ADR 0022](decisioni/0022-osservabilita.md)). Riusa lo stesso server
SMTP e lo stesso `MAIL_FROM`; vuota, l'avviso resta solo nei log.

## 9b. Assistente AI (facoltativo, Google Gemini)

Di default l'assistente risponde 503. Per attivarlo con Gemini ([ADR 0038](decisioni/0038-provider-ia-gemini.md))
servono una chiave da Google AI Studio e, nel `.env` della macchina:

```
AI_PROVIDER=gemini
AI_API_KEY=<chiave Gemini>
AI_MODEL=gemini-2.5-flash
```

poi `docker compose up -d` nella cartella `/opt/civilbeefy`. Con dati reali di aziende e dipendenti non
usare il piano gratuito: serve un progetto con fatturazione attiva e il contratto di elaborazione dati verificato.

## 10. Allegati (archivio S3)

Gli allegati (ADR 0016) stanno in un archivio compatibile S3, non nel database: serve un bucket e
le sue credenziali, non MinIO (quello è solo per lo sviluppo locale). Un fornitore europeo è
preferibile per i dati personali in SaaS (GDPR); va scelto dal titolare del prodotto. Nel `.env` della macchina:

```
S3_ENDPOINT=https://s3.eu-west-1.amazonaws.com   # vuoto per AWS S3 reale con l'SDK predefinito
S3_REGION=eu-west-1
S3_BUCKET=<nome del bucket>
S3_ACCESS_KEY=<chiave di accesso>
S3_SECRET_KEY=<chiave segreta>
S3_FORCE_PATH_STYLE=false   # true solo per un archivio self-hosted (es. un altro MinIO in produzione)
S3_RELEASES_BUCKET=<bucket dei rilasci>   # facoltativo: app Android e Windows per /app-desktop (ADR 0024); il token S3_* deve leggerlo
S3_AMMINISTRAZIONE_BUCKET=<bucket amministrazione>   # facoltativo: contratti delle aziende nella console (ADR 0032)
S3_AMMINISTRAZIONE_ACCESS_KEY=<chiave di accesso solo di quel bucket>
S3_AMMINISTRAZIONE_SECRET_KEY=<chiave segreta solo di quel bucket>
```

poi `docker compose up -d` nella cartella `/opt/civilbeefy`. Il bucket va creato a mano dal
fornitore scelto, con accesso privato: l'API non vi accede mai direttamente, solo con URL firmati
di breve durata (nessun byte passa dall'API). Unica eccezione: l'**eliminazione definitiva di
un'azienda** dalla console (ADR 0031) lista e cancella gli oggetti con prefisso `<tenant_id>/`, quindi
la chiave `S3_ACCESS_KEY` deve avere anche `s3:ListBucket` e `s3:DeleteObject` sul bucket degli
allegati; senza, l'eliminazione si ferma con un errore prima di toccare utenti e database.

**Bucket dell'amministrazione (contratti, ADR 0032)**: un terzo bucket, **privato**, nello stesso account
(endpoint e regione sono quelli delle altre `S3_*`), con una coppia di chiavi **valide solo per quel
bucket** (lettura, scrittura, `s3:ListBucket` ed eliminazione). Le chiavi degli allegati non lo toccano. Le
tre variabili `S3_AMMINISTRAZIONE_*` arrivano dai secret dell'environment `production` tramite il workflow
**Prepara server** (`S3_AMMINISTRAZIONE_BUCKET`, `S3_AMMINISTRAZIONE_ACCESS_KEY`, `S3_AMMINISTRAZIONE_SECRET_KEY`).
Senza `S3_AMMINISTRAZIONE_BUCKET` la scheda *Contratti* della console risponde 503.
I file si caricano e si scaricano dal browser dell'amministratore con URL firmati di 10 minuti, quindi **anche
questo bucket richiede una regola CORS**, ma solo con l'origine `https://<dominio>` (vedi sotto, «CORS del bucket
dell'amministrazione»). Il bucket rientra nel piano di backup (contiene contratti firmati) e l'eliminazione
definitiva di un'azienda ne cancella il prefisso `contratti/<tenant_id>/` **prima** di toccare utenti e database.

Per riscrivere nel `.env` della macchina le voci `S3_*` dopo aver creato o cambiato un secret, senza rifare
tutta la preparazione, usa il workflow **Aggiorna env** (Actions → Aggiorna env → Run workflow): aggiorna solo
le voci `S3_*` (quelle con valore vuoto restano invariate) e, con «Ricrea» attivo, ricrea il solo servizio `api`.

**CORS del bucket (obbligatorio)**: poiché il caricamento e lo scarico avvengono **direttamente dal
browser (o dall'app) verso il bucket**, il bucket deve ammettere le origini dell'app. Senza, il
caricamento fallisce in silenzio e le foto restano «in attesa di invio». Regola CORS (formato S3):

```json
[{
  "AllowedOrigins": ["https://<dominio-dell-app>", "http://tauri.localhost", "tauri://localhost"],
  "AllowedMethods": ["GET", "PUT"],
  "AllowedHeaders": ["Content-Type"],
  "MaxAgeSeconds": 3600
}]
```

`http://tauri.localhost` e `tauri://localhost` servono per l'app Windows e Android. Se l'origine
dell'app cambia, va aggiornata anche qui.

**CORS del bucket dell'amministrazione (contratti)**: la regola è diversa da quella degli allegati. Ammette
solo l'origine web (nessuna origine dell'app) e l'intestazione `x-amz-checksum-sha256`, con cui il `PUT`
firmato dimostra l'integrità del file. Su **Cloudflare R2**: dashboard → R2 → bucket dell'amministrazione →
*Settings* → *CORS Policy* → *Add CORS policy*, e incolla:

```json
[
  {
    "AllowedOrigins": ["https://<dominio-dell-app>"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["x-amz-checksum-sha256", "content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

L'origine deve coincidere **esattamente** con quella dell'app (schema e dominio, senza `/` finale né porta).
Senza questa regola il caricamento di un contratto fallisce nel browser con «blocked by CORS policy: Response
to preflight request doesn't pass access control check» e un 504 mostrato come errore dell'archivio: il
bucket non è guasto, manca la regola o manca `x-amz-checksum-sha256` negli header ammessi. Con un altro
fornitore S3 (formato `AllowedOrigins`/`AllowedMethods`/`AllowedHeaders` come sopra) la regola è la stessa.

## 11. Backup del database

In SSH, un backup al giorno alle 3 con 14 giorni di storico (applicazione e Keycloak):

```bash
mkdir -p /opt/civilbeefy/backup
crontab -e
```

e aggiungi la riga:

```
0 3 * * * cd /opt/civilbeefy && docker compose exec -T db pg_dumpall -U civil_beefy | gzip > backup/db-$(date +\%F).sql.gz && find backup -name 'db-*.sql.gz' -mtime +14 -delete
```

Per una copia fuori dalla macchina usa l'archivio a oggetti del fornitore cloud (o lo stesso bucket S3 degli allegati, in un prefisso a parte).

## 12. Log, metriche e allarmi (Grafana)

Voce 3.4 della roadmap, [ADR 0037](decisioni/0037-log-e-metriche-loki-prometheus-grafana.md). Il `compose.yml` avvia
Loki (log), Alloy (raccolta), Prometheus (metriche), un proxy di sola lettura del socket Docker e Grafana. Costo
stimato **1–1,5 GB di RAM** (limiti sommati 1,4 GB) e qualche GB di disco, **da misurare** su un'installazione di test.

- **Accesso**: `https://<dominio>/grafana`, solo dalla rete amministrativa (`ADMIN_ALLOWED_IPS`, come la console),
  utente `GRAFANA_ADMIN_USER` (predefinito `admin`) e password `GRAFANA_ADMIN_PASSWORD`. Il workflow *Prepara server*
  la genera nel `.env` (`grep GRAFANA_ADMIN_PASSWORD .env`); **il Deploy si ferma se manca**. Loki e Prometheus non
  sono raggiungibili da fuori.
- **Cosa c'è**: dashboard *Civil Beefy — panoramica* (stato dei servizi, richieste ed errori per tenant, memoria JVM,
  disco, ricerca log per `request_id` e per `tenant_id`) e 3 allarmi via email: servizio non sano oltre 2 minuti, 5xx sopra il 5% per
  5 minuti, disco oltre l'80%. Configurazione in `infra/deploy/cloud/osservabilita/`, copiata dal Deploy; se cambia,
  il Deploy riavvia i quattro servizi.
- **Email degli allarmi**: stesso SMTP delle notifiche (`EMAIL_ENABLED`, `SMTP_*`); destinatario `ALLARMI_EMAIL`
  (predefinito `HEALTH_ALERT_EMAIL`, altrimenti nessuno: gli allarmi restano visibili in Grafana).
- **Cercare un errore**: copia il `request_id` dall'errore in console (o dall'intestazione `X-Request-Id`) nella
  casella in alto della dashboard.

Variabili facoltative (tutte con un valore predefinito nel `compose.yml`):

| Variabile | Predefinito | Significato |
|-----------|-------------|-------------|
| `GRAFANA_ADMIN_USER` | `admin` | utente locale di Grafana |
| `GRAFANA_ADMIN_PASSWORD` | — (obbligatoria) | password dell'amministratore, generata da *Prepara server* |
| `ALLARMI_EMAIL` | `HEALTH_ALERT_EMAIL` | destinatario degli allarmi |
| `GRAFANA_MAIL_FROM` | `noreply@<APP_DOMAIN>` | mittente delle email di Grafana (usa lo stesso dominio di `MAIL_FROM`) |
| `GRAFANA_SMTP_ENABLED` | `EMAIL_ENABLED` | invio email di Grafana |
| `GRAFANA_SMTP_STARTTLS_POLICY` | `OpportunisticStartTLS` | `MandatoryStartTLS` se il server SMTP lo richiede |
| `PROMETHEUS_RETENTION`, `PROMETHEUS_RETENTION_SIZE` | `30d`, `2GB` | conservazione delle metriche e tetto su disco |
| `LOKI_MEM_LIMIT`, `PROMETHEUS_MEM_LIMIT`, `GRAFANA_MEM_LIMIT`, `ALLOY_MEM_LIMIT` | `512m`, `384m`, `256m`, `192m` | limiti di memoria |

La conservazione dei log (14 giorni) si cambia in `infra/deploy/cloud/osservabilita/loki/loki.yml` (`retention_period`), non da variabile. Loki non ha un tetto di dimensione: i log si contengono con la retention e con limiti di ingresso; controlla
`docker system df -v` dopo i primi giorni. Gli archivi stanno nei volumi `loki-data`, `prometheus-data`,
`grafana-data`, `alloy-data` (non `db-data`) e **non** sono nei backup: si possono perdere. Per liberare spazio:
`docker compose stop loki && docker volume rm civilbeefy_loki-data` (si perde lo storico dei log).

## 13. Comandi utili sulla macchina

Nella cartella `/opt/civilbeefy`:

| Cosa | Comando |
|------|---------|
| Stato dei servizi | `docker compose ps` |
| Log (es. API) | `docker compose logs -f api` |
| Riavviare tutto | `docker compose restart` |
| Applicare modifiche al `.env` | `docker compose up -d` |
| Spazio su disco | `df -h` e `docker system df` |

## 14. App desktop

All'avvio l'app desktop chiede l'indirizzo del server: `https://<dominio>`.

## Il frontend: dove ospitarlo gratis

La scelta consigliata è quella di questa guida: **la web app sulla stessa macchina**, dietro Caddy.
È gratuita, ha un solo indirizzo (nessuna configurazione CORS, un solo certificato) e il traffico
compreso (10 TB al mese) è largamente sufficiente.

Alternative gratuite, utili più avanti:

| Opzione | Quando ha senso | Cosa cambia |
|---------|-----------------|-------------|
| **Cloudflare davanti alla macchina** (DNS con proxy, piano Free) | utenti sparsi, protezione da attacchi, cache | solo il DNS: il dominio deve essere gestito da Cloudflare |
| **Cloudflare Pages** (statico, banda illimitata) | separare la web dalla macchina | `config.json` con `apiUrl` assoluto e origine della web in `CORS_ALLOWED_ORIGINS` dell'API |
| Netlify, Vercel, GitHub Pages | come sopra | limiti di banda o uso commerciale da verificare nei loro piani gratuiti |

## Problemi frequenti

| Sintomo | Soluzione |
|---------|-----------|
| Il sito non risponde | Porte del passo 2 (security list **e** iptables); `docker compose ps` sulla macchina. |
| Errore di certificato nei primi minuti | Caddy sta ottenendo il certificato: attendi; `docker compose logs caddy`. Serve che il dominio punti già all'IP e che la porta 80 sia aperta. |
| Deploy: «Immagine … non trovata» | *Release immagini* non è ancora terminato (o è fallito) per quel commit. |
| Deploy: errore SSH «Host key verification failed» | `CLOUD_SSH_KNOWN_HOSTS` non corrisponde: ripeti `ssh-keyscan` (es. dopo aver ricreato la macchina). |
| Login: «Invalid parameter: redirect_uri» | `APP_DOMAIN` nel `.env` diverso dall'indirizzo con cui apri il sito. |
| Dopo l'accesso: «Nessuna azienda associata» o errore 403 | L'utente non ha l'attributo `tenant_id` o l'azienda non esiste (`DEMO_ENABLED=true` per quella demo). |
