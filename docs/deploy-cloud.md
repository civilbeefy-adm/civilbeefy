# Installare e gestire Civil Beefy su un server (VPS o cloud)

Risultato: Civil Beefy su `https://<tuo-dominio>`, con HTTPS automatico. Ogni merge su `main`
costruisce tutto e installa in produzione **dopo la tua approvazione**. Vale per qualsiasi server
Linux raggiungibile via SSH (VPS Aruba, OVH, Hetzner… o macchina di un fornitore cloud). La prima parte
(passi 0–8) installa; dal passo 9 in poi c'è la gestione: utenti, rilasci, email, allegati, backup, log.

```
Internet ──HTTPS──▶ Caddy ──┬── /       ▶ web (Angular, nginx) + installer dell'app desktop
 (80/443)                   ├── /api/*  ▶ api (Spring Boot) ──┐
                            └── /sso/*  ▶ keycloak (login) ───┴──▶ PostgreSQL
```

I file di produzione sono in `infra/deploy/cloud/`.

## Il percorso in breve

| # | Passo | Dove | Chi |
|---|-------|------|-----|
| 1 | Chiavi SSH | PC | a mano, una volta |
| 2 | Ordinare il VPS | pannello del fornitore | a mano |
| 3 | Utente `ubuntu` con le chiavi | VPS, come root | a mano, un comando |
| 4 | Dominio | DuckDNS o DNS | a mano |
| 5 | Environment `production` | GitHub | a mano, una volta |
| 6 | **Prepara server**: aggiornamenti, firewall, SSH, Docker, `.env`, backup | GitHub Actions | workflow |
| 7 | **Rilascio**: build, immagini, installer desktop (automatico a ogni merge) → **Deploy** avviato da te | GitHub Actions | un clic per ogni rilascio |

## 0. Che macchina scegliere

| | Minimo | Consigliato |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GB (prove, pochi utenti) | **8 GB** |
| Disco | 40 GB | 80 GB |
| Sistema | Ubuntu 24.04 LTS (va bene anche 22.04) | |

Esempi (prezzi IVA esclusa, novembre 2026): **Aruba VPS H.4-8** (4 vCPU, 8 GB, 80 GB, data center
in Italia), **OVHcloud VPS-2** (4 vCore, 8 GB, 75 GB, Milano). Le immagini sono pubblicate per x86
(amd64) e ARM (arm64): va bene qualsiasi processore. Scelte e alternative:
[ADR 0002](decisioni/0002-deploy-target.md).

## 1. Chiavi SSH sul tuo PC

Due chiavi (PowerShell su Windows):

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\civilbeefy" -C "civilbeefy"
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\civilbeefy-deploy" -C "github-deploy"
```

- `civilbeefy`: **la tua**, per collegarti. Proteggila con una passphrase e salvala in un password
  manager (se la dimentichi: [Problemi frequenti](#problemi-frequenti)).
- `civilbeefy-deploy`: per GitHub (Prepara server e Deploy). **Senza passphrase** (Invio due volte).

Per non riscrivere la passphrase a ogni collegamento, agente SSH di Windows (PowerShell come
amministratore, una volta: `Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent`;
poi, normale: `ssh-add "$env:USERPROFILE\.ssh\civilbeefy"`).

Sul server vanno solo le chiavi **pubbliche** (`.pub`); le private non si condividono mai.

## 2. Ordinare il VPS

- **Sistema operativo**: Ubuntu Server 24.04 LTS, senza applicazioni o pannelli preinstallati.
- **Chiave SSH**: se il modulo la chiede, incolla `civilbeefy.pub`
  (`Get-Content "$env:USERPROFILE\.ssh\civilbeefy.pub"`). **Aruba** la rifiuta se c'è il commento
  finale con uno spazio: incolla solo `ssh-ed25519 AAAA…`.
- **Password di root** (Aruba): robusta, nel password manager; servirà solo in emergenza.
- **Servizi aggiuntivi** (firewall a pagamento, storage, switch): non servono.
- **Data center**: in Italia o nell'UE.

Annota l'**indirizzo IPv4** del VPS.

**Firewall del fornitore.** Se il pannello ha un firewall (security group, regole di rete), apri in ingresso da `0.0.0.0/0`: TCP 80 (certificati Let's Encrypt e reindirizzamento a HTTPS), TCP 443 (Civil Beefy) e, facoltativa, UDP 443 (HTTP/3). **Prepara server** configura `ufw` sulla macchina; su immagini con regole `iptables` proprie, apri le porte a mano, per esempio `sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT` (e così per la 80).

## 3. Utente `ubuntu` con le chiavi

Collegati come root (su OVH l'utente iniziale è già `ubuntu`: usa `ubuntu@` e `sudo` davanti ai comandi):

```powershell
ssh -i "$env:USERPROFILE\.ssh\civilbeefy" root@<IP>
```

Crea l'utente `ubuntu` (sudo senza password, serve a Prepara server) con la tua chiave e quella del
deploy. Sostituisci `<CHIAVE DEPLOY>` con il contenuto di `civilbeefy-deploy.pub`:

```bash
id ubuntu > /dev/null 2>&1 || adduser --disabled-password --gecos "" ubuntu; usermod -aG sudo ubuntu && echo 'ubuntu ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-ubuntu && chmod 440 /etc/sudoers.d/90-ubuntu && mkdir -p /home/ubuntu/.ssh && cat /root/.ssh/authorized_keys > /home/ubuntu/.ssh/authorized_keys && echo "<CHIAVE DEPLOY>" >> /home/ubuntu/.ssh/authorized_keys && chown -R ubuntu:ubuntu /home/ubuntu/.ssh && chmod 700 /home/ubuntu/.ssh && chmod 600 /home/ubuntu/.ssh/authorized_keys
```

Poi leggi l'**impronta del server**, che GitHub userà per riconoscerlo (sostituisci l'IP):

```bash
echo "<IP> $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
```

Verifica da un'altra finestra: `ssh -i "$env:USERPROFILE\.ssh\civilbeefy" ubuntu@<IP>`.

## 4. Dominio

Let's Encrypt rilascia certificati solo a un nome a dominio:

- **Gratis**: [DuckDNS](https://www.duckdns.org) → crea il sottodominio (es. `civilbeefy`), metti
  l'IP del VPS in *current ip* e premi *update ip*.
- **Dominio tuo**: record **A** verso l'IP del VPS.

Verifica con un DNS pubblico: `nslookup civilbeefy.duckdns.org 1.1.1.1` deve rispondere con l'IP.
Se senza `1.1.1.1` risponde *Non-existent domain*, è il DNS della rete del PC (es. aziendale): il
dominio funziona comunque; per aprire il sito usa un'altra rete (es. l'hotspot del telefono).

## 5. GitHub: environment e variabili

Repository → *Settings → Environments → New environment* → **`production`**:

| Tipo | Nome | Valore |
|------|------|--------|
| Secret | `CLOUD_SSH_HOST` | IP del VPS |
| Secret | `CLOUD_SSH_USER` | `ubuntu` |
| Secret | `CLOUD_SSH_PRIVATE_KEY` | contenuto **intero** di `civilbeefy-deploy` (senza `.pub`): `Get-Content "$env:USERPROFILE\.ssh\civilbeefy-deploy" \| Set-Clipboard` |
| Secret | `CLOUD_SSH_KNOWN_HOSTS` | la riga dell'impronta del passo 3 |
| Variable | `APP_DOMAIN` | es. `civilbeefy.duckdns.org` |
| Variable | `ACME_EMAIL` | la tua email, per Let's Encrypt (avvisi sui certificati) |
| Variable | `CLOUD_APP_DIR` | facoltativa, default `/opt/civilbeefy` |

I secret `CLOUD_SSH_*` valgono per qualsiasi server. Se `CLOUD_SSH_HOST` è un nome a dominio,
anche la riga dell'impronta deve iniziare con lo stesso nome.

Nella stessa pagina, **Deployment branches and tags** → *Selected branches* → `main`: il deploy
parte solo dalla versione ufficiale.

**Approvazione dei deploy.** In un repository **privato** GitHub offre i *Required reviewers* degli
environment solo con il piano Enterprise. Al loro posto, a ogni rilascio il job **approvazione** apre
un'issue «Rilascio pronto» (ti arrivano email e notifica, anche sull'app GitHub del telefono) e aspetta:

- commenti **`/deploy`** → il deploy parte nello stesso run;
- commenti **`/annulla`** → la produzione resta com'è;
- nessuna risposta entro **30 minuti** → la richiesta scade (avvia **Deploy** a mano quando vuoi).

Conta solo il commento di chi ha accesso in scrittura al repository. L'attesa consuma minuti di
GitHub Actions (uno al minuto): per cambiarne la durata, variabile di repository
`DEPLOY_APPROVAL_MINUTES`. Un rilascio più recente sostituisce quello in attesa.

Con un piano che offre i *Required reviewers* (repository pubblico o Enterprise) si può invece usare
`AUTO_DEPLOY` = `true` con i revisori su `production`. **Mai `AUTO_DEPLOY` senza Required reviewers**:
installerebbe senza conferma.

## 6. Prepara server

**Actions → Prepara server → Run workflow** (approva quando richiesto). Sulla macchina, come root
via `sudo`, il workflow:

1. installa aggiornamenti e attiva quelli di sicurezza automatici (attende quelli già in corso);
2. imposta il fuso orario Europe/Rome;
3. firewall `ufw`: solo 22, 80, 443 (TCP e UDP);
4. SSH **solo con chiave**, niente accesso di root;
5. installa Docker e Compose, mette `ubuntu` nel gruppo `docker`;
6. crea `/opt/civilbeefy` e il **`.env` con password casuali**, solo se non esiste già (le password
   nascono sulla macchina e non passano mai da GitHub); in un `.env` esistente aggiunge solo le voci
   introdotte dopo (es. il segreto della console di piattaforma);
7. backup del database ogni notte alle 3 in `/opt/civilbeefy/backup`, 14 giorni di storico.

È idempotente: si può rilanciare (es. dopo aver cambiato fornitore o per rimettere in ordine la
macchina). Se gli aggiornamenti richiedono un riavvio lo segnala; rilancialo con **Riavvia** spuntato.

Per il primo accesso a Keycloak ti serve la password generata, che resta sulla macchina:

```bash
grep KEYCLOAK_ADMIN_PASSWORD /opt/civilbeefy/.env
```

Salvala nel password manager. Per cambiare altri valori (email SMTP, marchio, link legali):
`nano /opt/civilbeefy/.env`, poi `cd /opt/civilbeefy && docker compose up -d`. Significato delle
voci: [`infra/deploy/cloud/.env.example`](../infra/deploy/cloud/.env.example).

## 7. Rilasci

A ogni merge su `main`, **Release immagini**:

1. pubblica su GHCR le immagini di API e web per amd64 e arm64;
2. apre l'issue **«Rilascio pronto»** e aspetta il tuo **`/deploy`** (vedi passo 5);
3. dopo `/deploy` esegue **Deploy** per la stessa versione, nello stesso run.

L'app per Windows e Android non fa parte di questo rilascio: dopo un **Deploy** riuscito la pubblicano
nel bucket S3 dei rilasci **Pubblica desktop** e **Pubblica APK** ([ADR 0024](decisioni/0024-apk-su-storage-s3.md)).

**Deploy**:

1. verifica che le immagini di quel commit esistano;
2. **controlla la macchina**: Docker utilizzabile, `.env` presente, `APP_DOMAIN` uguale a quello
   dell'environment, `ACME_EMAIL` valida, segreto della console, spazio libero;
3. copia compose, Caddyfile, realm e tema di Keycloak del commit (e riavvia Keycloak se i realm cambiano);
4. verifica la configurazione, scarica le immagini (accesso a GHCR valido solo per quel job), avvia;
5. attende che `https://<dominio>/api/health` risponda (fino a 5 minuti).

Per **tornare indietro**: **Deploy** con un commit precedente (40 caratteri, da *Commits* su GitHub).

La prima volta Keycloak e il certificato richiedono 1–2 minuti. Poi apri `https://<dominio>`.
Le app per Windows e Android si scaricano da `https://<dominio>/app-desktop` (link «App per Windows
e Android» nella pagina di accesso); al primo avvio chiedono l'indirizzo del server, mostrato nella
stessa pagina.

## 8. Primo accesso: console di piattaforma

Aziende, licenze e utenti si gestiscono dalla **console di piattaforma** su `https://<dominio>/console`
(password + codice OTP; i dipendenti non possono entrarci). La prima volta crea il tuo account di
amministratore della piattaforma nella console di Keycloak (realm `piattaforma`), poi lavori solo
nella console: [console-piattaforma.md](console-piattaforma.md).

Per un'installazione già avviata prima della console: lancia **Prepara server** (aggiunge al `.env`
il segreto della console) e poi **Deploy**.

## Fare a mano invece di Prepara server

Gli stessi passi, se preferisci (come `ubuntu`):

```bash
sudo apt update && sudo apt -y upgrade && sudo apt -y install unattended-upgrades
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw --force enable
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/01-civilbeefy.conf && sudo systemctl reload ssh
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker ubuntu
```

Il file SSH si chiama `01-…` perché `sshd` usa il **primo** valore che trova e legge i file in ordine
alfabetico: molti VPS hanno `50-cloud-init.conf` con `PasswordAuthentication yes`, che vincerebbe su
un file `99-…`. Verifica con `sudo sshd -T | grep -Ei 'passwordauthentication|permitrootlogin'`
(deve dire `no` per entrambi).

Dopo `usermod` esci e ricollegati. Per il `.env` copia
[`infra/deploy/cloud/.env.example`](../infra/deploy/cloud/.env.example) in `/opt/civilbeefy/.env`
(`chmod 600`) e genera ogni password con `openssl rand -hex 24`.

## 9. Keycloak: amministratore e utenti

Il realm di produzione **non ha utenti**: si creano in Keycloak. Guida completa (utenti, ruoli,
nuove aziende e licenze): [gestione-utenti-e-aziende.md](gestione-utenti-e-aziende.md). Prima di
aprire il servizio ad altri leggi anche [privacy-gdpr.md](privacy-gdpr.md) (contratti e informative;
link configurabili con `LEGAL_PRIVACY_URL` e `LEGAL_TERMS_URL` nel `.env`).

1. Apri `https://<dominio>/sso/admin` ed entra con `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` del `.env`.
2. **Amministratore definitivo**: nel realm *master* → *Users → Add user* (il tuo nome), password,
   *Role mapping → admin*. L'utente `admin` del `.env` **resta**: lo usa `keycloak-setup`, che allinea il client di servizio e la configurazione di Keycloak (nessuna variabile nuova: legge il realm montato in `/realm`).
   Poi crea il tuo amministratore della piattaforma e usa la console:
   [console-piattaforma.md](console-piattaforma.md).
3. Passa al realm **civil-beefy** → *Users → Add user* per ogni persona:
   - email (è anche lo username, ADR 0045), nome e cognome;
   - **Attributes**: `tenant_id` = `00000000-0000-7000-8000-00000000de00` (l'azienda demo, attiva con
     `DEMO_ENABLED=true`);
   - nessun ruolo in Keycloak: i ruoli si assegnano poi dall'app o dalla console (database);
   - **Credentials**: password con *Temporary* attivo (al primo accesso la cambiano).
4. Facoltativo: *Realm settings → Email* con l'SMTP (vedi sotto), per il «Password dimenticata?».

Per più aziende clienti servirà un'area di amministrazione dei tenant (non ancora disponibile):
per ora ogni azienda richiede una riga in `tenants` e una licenza.

## 10. Aggiornare, tornare indietro, senza interruzioni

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

### Permessi degli utenti

I permessi vengono solo dal database (ADR 0035): Keycloak gestisce l'identità, non i ruoli. Non c'è una variabile da
impostare (`SORGENTE_PERMESSI` non esiste più: se è ancora nel `.env`, si può togliere). Un utente senza ruoli nel
database non ha permessi. Al log di avvio, nessun WARN «aziende senza titolare del ruolo di sistema» (gauge
`civilbeefy.permessi.aziende_senza_titolare` a zero); se compare, assegna il ruolo dalla console. Ogni lettura fallita
conta in `civilbeefy.permessi.letture_fallite` e l'utente non ottiene permessi (mai quelli di una cache scaduta).

## 11. Installazione pulita (go-live)

Per ripartire da zero, con database vuoto e **nessun utente** in Keycloak:

1. Actions → **Reinstalla da zero** → *Run workflow*, scrivendo il dominio (`APP_DOMAIN`) come
   conferma. Il workflow salva un dump in `backup/` sulla macchina, ferma i servizi, cancella il
   volume del database (app **e** Keycloak: aziende, licenze, utenti) e imposta
   `POSTGRES_USER=civil_beefy` e `DEMO_ENABLED=false` nel `.env`.
   Restano i certificati HTTPS, il `.env`, le immagini e gli allegati nel bucket S3 (da svuotare a mano se serve).
2. Actions → **Deploy** → *Run workflow*: PostgreSQL crea il database `civil_beefy`, Flyway applica
   le migrazioni e Keycloak reimporta i realm (senza utenti).
3. Passo 9: accedi a `/sso/admin` con `KEYCLOAK_ADMIN`, crea l'amministratore della piattaforma e
   da lì le aziende clienti.

## 12. Email delle notifiche (facoltativo)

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

Facoltativo, con `EMAIL_ENABLED=true`: `CIVIL_BEEFY_PLATFORM_ALERT_EMAILS=<email1>,<email2>` riceve il riepilogo
giornaliero dei pagamenti delle aziende (sospensioni, preavvisi, ritardi, scadenze vicine; nessuna email se non c'è
nulla, [ADR 0058](decisioni/0058-processo-giornaliero-pagamenti.md)). Vuota, le scadenze e le sospensioni automatiche
avvengono comunque. L'orario (predefinito 6:15, ora di Roma) si cambia con `PLATFORM_ECONOMICS_CRON` (espressione cron di Spring).

## 13. Assistente AI (facoltativo, Google Gemini)

Di default l'assistente risponde 503. Per attivarlo con Gemini ([ADR 0038](decisioni/0038-provider-ia-gemini.md))
servono una chiave da Google AI Studio e, nel `.env` della macchina:

```
AI_PROVIDER=gemini
AI_API_KEY=<chiave Gemini>
AI_MODEL=gemini-2.5-flash
```

poi `docker compose up -d` nella cartella `/opt/civilbeefy`. Con dati reali di aziende e dipendenti non
usare il piano gratuito: serve un progetto con fatturazione attiva e il contratto di elaborazione dati verificato.

## 14. Allegati (archivio S3)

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

## 15. Backup del database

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

## 16. Log, metriche e allarmi (Grafana)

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

## 17. Comandi utili sulla macchina

Nella cartella `/opt/civilbeefy`:

| Cosa | Comando |
|------|---------|
| Stato dei servizi | `docker compose ps` |
| Log (es. API) | `docker compose logs -f api` |
| Riavviare tutto | `docker compose restart` |
| Applicare modifiche al `.env` | `docker compose up -d` |
| Spazio su disco | `df -h` e `docker system df` |

## 18. App desktop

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

| Sintomo | Causa e soluzione |
|---------|-------------------|
| Il pannello rifiuta la chiave SSH | Togli il commento finale (testo dopo la chiave); in alternativa usa una chiave RSA (`ssh-keygen -t rsa -b 4096`) |
| `Enter passphrase for key` | È la passphrase della **tua** chiave: è normale |
| Passphrase dimenticata | Crea una nuova `civilbeefy` (passo 1, rispondi `y` a *Overwrite*); come root (password o console web del fornitore) metti la nuova `.pub` in `/root/.ssh/authorized_keys` e in `/home/ubuntu/.ssh/authorized_keys` al posto della vecchia (lascia la chiave del deploy) |
| `Saving key "\\civilbeefy" failed: Permission denied` | Nel comando manca `$env:USERPROFILE\.ssh\`: il file finirebbe in `C:\` |
| `Waiting for cache lock … unattended-upgr` | Aggiornamenti automatici in corso: aspetta (Prepara server attende da solo) |
| Schermate viola durante gli aggiornamenti | **Invio** sul valore proposto (Prepara server non le mostra) |
| `docker ps`: *permission denied … docker.sock* | L'utente è stato appena aggiunto al gruppo `docker`: esci e ricollegati |
| `ssh-keyscan`: *unsupported KEX method* | OpenSSH di Windows troppo vecchio: leggi l'impronta dalla macchina (passo 3) |
| `nslookup`: *Non-existent domain* | Prova `nslookup <dominio> 1.1.1.1`; se risponde, è il DNS della rete del PC |
| Prepara server: *deve poter usare sudo senza password* | Rifai il comando del passo 3 come root |
| Workflow: *No ED25519 host key is known* / *Host key verification failed* | `CLOUD_SSH_KNOWN_HOSTS` non corrisponde al server: rigenera la riga sul server (passo 3) e incollala intera, su una riga. Il workflow stampa l'impronta che ha ricevuto (*Impronta del server: SHA256:…*): sul server confrontala con `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` |
| Workflow: *indirizzo diverso da CLOUD_SSH_HOST* | La riga dell'impronta deve iniziare con lo stesso indirizzo scritto in `CLOUD_SSH_HOST` (es. entrambi l'IP) |
| Workflow: *Permission denied (publickey)* | Manca la chiave pubblica del deploy in `/home/ubuntu/.ssh/authorized_keys`, o `CLOUD_SSH_PRIVATE_KEY` è incompleto (deve includere le righe `BEGIN`/`END`) |
| Deploy: *Docker non è installato* / *Manca .env* | Lancia **Prepara server** |
| Deploy: *APP_DOMAIN … non è* / *ACME_EMAIL … non valido* | Correggi `/opt/civilbeefy/.env` o la variabile dell'environment |
| Il deploy non parte dopo un merge | Aspetta il tuo `/deploy` sull'issue «Rilascio pronto» (30 minuti); scaduto, avvia **Deploy** a mano |
| `/deploy` non fa partire nulla | Va scritto da un account con accesso in scrittura, sull'issue del rilascio ancora aperta |
| Non vedo *Required reviewers* nell'environment | Repository privato senza GitHub Enterprise: la funzione non c'è; si approva con `/deploy` sull'issue |
| Il deploy è partito senza chiedere approvazione | `AUTO_DEPLOY = true` senza *Required reviewers*: togli subito la variabile |
| Console: *Accesso amministrativo non consentito da questa rete* | `ADMIN_ALLOWED_IPS` nel `.env` non comprende la tua rete ([console-piattaforma.md](console-piattaforma.md)) |
| Deploy: *Manca PLATFORM_KEYCLOAK_CLIENT_SECRET* | Lancia **Prepara server**, che lo aggiunge al `.env` |
| La pagina di accesso ha l'aspetto standard di Keycloak (sfondo scuro, niente logo) | Tema non caricato: sul VPS `cd /opt/civilbeefy && docker compose restart keycloak` (dalla versione con il tema sul posto il Deploy lo fa da solo) |
| Il sito non ha il certificato | Porte 80/443 chiuse (firewall del fornitore) o DNS non aggiornato; log: `docker compose logs caddy` |
| Il sito non risponde | Porte del passo 2 (firewall del fornitore **e** `ufw`/`iptables`); `docker compose ps` sulla macchina. |
| Errore di certificato nei primi minuti | Caddy sta ottenendo il certificato: attendi; `docker compose logs caddy`. Serve che il dominio punti già all'IP e che la porta 80 sia aperta. |
| Login: «Invalid parameter: redirect_uri» | `APP_DOMAIN` nel `.env` diverso dall'indirizzo con cui apri il sito. |
| Dopo l'accesso: «Nessuna azienda associata» o errore 403 | L'utente non ha l'attributo `tenant_id` o l'azienda non esiste (`DEMO_ENABLED=true` per quella demo). |

