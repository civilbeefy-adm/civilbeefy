# Console di piattaforma

La console di piattaforma (`https://<dominio>/console`) è l'applicazione di amministrazione per
**chi gestisce il servizio**: crea le aziende clienti, ne gestisce licenze e utenti, sospende o
riattiva un'azienda, e tiene il registro di ogni operazione. **I dipendenti delle aziende non
possono entrarci**, nemmeno gli amministratori di un'azienda. Decisioni e motivi:
[ADR 0010](decisioni/0010-console-piattaforma.md).

## Come è protetta

| Livello | Protezione |
|---------|------------|
| Accesso | Realm Keycloak **separato** (`piattaforma`): i dipendenti non hanno un account lì |
| Login | Password di almeno 14 caratteri **e codice OTP obbligatorio** (app come Google Authenticator, Microsoft Authenticator); blocco dopo 5 tentativi falliti; sessione di 15 minuti di inattività, al massimo 8 ore |
| API | `/api/platform/**` accetta **solo** token del realm `piattaforma` con il ruolo `platform-admin`; un token di un dipendente viene rifiutato (401), anche se è amministratore della sua azienda |
| Database | Le aziende e le licenze di tutti si leggono con una policy dedicata (`app.worker = 'platform-admin'`); i dati delle aziende (clienti, notifiche…) restano **invisibili** alla console |
| Utenti | L'API gestisce gli utenti in Keycloak con un client di servizio che può solo gestire gli utenti del realm delle aziende (non i client, non gli altri realm) |
| Rete (facoltativo) | `ADMIN_ALLOWED_IPS` nel `.env`: console, login degli amministratori, console di Keycloak e osservabilità (`/actuator/*`, [ADR 0022](decisioni/0022-osservabilita.md)) rispondono solo da quegli indirizzi |
| Tracciabilità | Ogni operazione nel registro: chi, quando, su quale azienda, cosa (mai password) |

## Primo accesso (una volta, sul server di produzione)

Guida breve, con la risoluzione dei problemi: [Guida rapida all'accesso](#guida-rapida-allaccesso), in fondo a questo file.

Dopo il primo deploy con la console, crea il tuo account di amministratore della piattaforma:

1. Apri la console di Keycloak: `https://<dominio>/sso/admin`, utente `admin`, password sul server:
   `grep KEYCLOAK_ADMIN_PASSWORD /opt/civilbeefy/.env`.
2. In alto a sinistra scegli il realm **piattaforma** (non *civil-beefy*, non *master*).
3. **Users → Add user**: nome utente (es. il tuo nome), email, nome, cognome → **Create**.
4. **Role mapping → Assign role → Filter by realm roles** → `platform-admin` → **Assign**.
5. **Credentials → Set password**: una password provvisoria, *Temporary* attivo.
6. Apri `https://<dominio>/console`, entra con l'utente appena creato: Keycloak chiede di
   **scegliere una nuova password** (almeno 14 caratteri) e di **configurare l'OTP** inquadrando il
   QR code con l'app sul telefono.

Da qui in poi lavori solo nella console. Per un altro amministratore ripeti i passi 3–5.

L'utente `admin` di Keycloak (realm *master*) **non va eliminato**: lo usa il servizio
`keycloak-setup` per tenere allineata la configurazione. La sua password è casuale e sta solo nel
`.env`; per proteggerlo meglio imposta `ADMIN_ALLOWED_IPS`.

## Uso

**Nuova azienda** — *Aziende → Nuova azienda* apre una pagina a sé (non una finestra) con le sezioni Azienda, Dati fiscali, Indirizzo, Referente principale e Licenza: ragione sociale (la sigla si propone da sola), dati
fiscali (P.IVA con cifra di controllo, codice fiscale, email, **almeno uno tra codice SDI e PEC**),
indirizzo, referente principale, piano, utenti acquistati, scadenza (vuota = senza scadenza), funzioni
incluse (es. assistente AI con la quota mensile). Con i dati del referente principale la console crea
l'account amministratore (nome di accesso = email del referente, ruolo di sistema «Amministratore di Sistema») e mostra **una sola volta** la password provvisoria;
l'account conta come uno degli utenti acquistati. Se il provider di identità non risponde l'azienda
non viene creata.

**Nuovo utente** — nella pagina dell'azienda, *Utenti → Nuovo utente*: nome, cognome, email, nome
utente e ruolo (`Amministratore`, `Operatore`, `Consultazione`). La console mostra **una sola volta**
la password provvisoria: consegnala all'utente in modo riservato; al primo accesso ne sceglie una
sua. L'utente è già collegato all'azienda: niente `tenant_id` da copiare.

**Scheda azienda** — intestazione con nome, stato e sigla/P.IVA; il menu *Azioni* contiene sospendi/riattiva, archivia ed elimina definitivamente. Il contenuto è in schede: *Azienda* (dati e licenza), *Anagrafica* (dati fiscali e referenti), *Contratti*, *Utenti*, *Ruoli*, *Registro*.

**Errori** — voce *Errori* nella barra della console ([modulo](moduli/errori.md), [ADR 0034](decisioni/0034-errori-console-piattaforma.md)).
Elenca gli avvisi e gli errori dell'API raggruppati per impronta, con livello, testo, numero di occorrenze,
aziende coinvolte, prima e ultima occorrenza; filtri per periodo, livello, azienda e identificativo della
richiesta. Aprendo un gruppo si vedono le occorrenze (ora, azienda, richiesta) e lo stack trace. Sola
lettura (nessuna voce nel registro); si conservano 30 giorni. Non contiene mai valori dei log né messaggi
delle eccezioni: il dettaglio completo sta nei log del server, da cercare con l'identificativo della richiesta.

**Dashboard clienti e costi** — voci *Dashboard* e *Costi* nella barra della console
([modulo](moduli/dashboard-clienti.md)). La dashboard mostra, per mese, trimestre o anno e con il
confronto sullo stesso periodo dell'anno prima: clienti per stato, nuovi e persi, utenti usati e acquistati,
costi (generali e attribuiti, per categoria e per mese), licenze in scadenza entro 90 giorni e la tabella per
cliente; *Clienti CSV* e *Costi CSV* esportano i dati (ogni esportazione va nel registro). I costi si
inseriscono a mano in *Costi*: data, importo, categoria, descrizione e azienda facoltativa (vuota = costo
generale). API: `GET /api/platform/dashboard?period=month|quarter|year&year=&n=`, `GET …/dashboard/export/clients.csv` e `costs.csv`, `GET /api/platform/costs`, `PUT`/`DELETE /api/platform/costs/{id}` (solo `platform:admin`, `DELETE` idempotente). Dalla voce 1.4 (seconda consegna) la dashboard legge anche scadenze, incassi e contratti: entrate ricorrenti mensili (quote di oggi dei clienti attivi), ricavi attesi (per mese di competenza) e incassati (per data di incasso), margine = incassato − costi, tutti netti di IVA e confrontati con l'anno prima; elenchi «Pagamenti in ritardo» (residuo lordo, dalla scadenza più vecchia) e «Contratti in scadenza» entro 90 giorni (fasce 30/60/90); nella tabella per cliente quota mensile, incassato, in ritardo, margine e scadenza del contratto più recente, anche nel CSV.

**Preventivo costi** — voce *Preventivo* nella barra della console, dopo *Costi* ([modulo](moduli/preventivo-costi.md), [ADR 0041](decisioni/0041-preventivo-costi-console.md)). Stima dei costi mensili di esercizio per scenario (server con Docker o Kubernetes, database in Docker o gestito) con confronto delle quattro combinazioni; calcolo solo nel browser, senza API né dati salvati.

**Altre operazioni**

| Cosa | Dove |
|------|------|
| Cambiare ruolo | menu *Ruolo* nella riga dell'utente |
| Disattivare un utente (es. uscito dall'azienda) | interruttore *Attivo*: non entra più e le sue sessioni si chiudono subito |
| Password dimenticata | icona della chiave: nuova password provvisoria, sessioni chiuse |
| Cambiare piano, utenti acquistati, scadenza, funzioni | scheda *Licenza* → *Salva licenza* (gli utenti acquistati non possono scendere sotto gli utenti esistenti: disattivane prima) |
| Dati fiscali, indirizzo, note | scheda *Anagrafica* |
| Referenti (uno solo principale, mai l'ultimo da eliminare) | scheda *Anagrafica*, riquadro *Referenti*: per cambiare principale modifica un altro referente e spunta *Referente principale* |
| Contratto firmato (anche più versioni, addendum, rinnovi) | scheda *Contratti*: *Nuovo contratto* (titolo, date informative, note), poi *Carica file* (qualunque tipo, fino a 50 MB); *Nuova versione* sostituisce il file e conserva le precedenti; *Scarica* apre un link valido 10 minuti. Contratti e versioni non si cancellano dalla console ([ADR 0032](decisioni/0032-contratti-bucket-amministrazione.md)) |
| Elenco | filtro *Attive e sospese / Archiviate / Tutte*, ricerca per ragione sociale, sigla o P.IVA, utenti usati / acquistati |
| Fine rapporto: archiviare | *Archivia*: utenti bloccati come per la sospensione, dati conservati, l'azienda esce dall'elenco predefinito; *Riattiva* la riapre |
| Fine rapporto: eliminare | solo da archiviata, *Elimina definitivamente*: si digita la ragione sociale; cancella dati, utenti in Keycloak, file in S3 e contratti. Resta solo la voce minima in `tenant_deletions` ([ADR 0031](decisioni/0031-eliminazione-definitiva-azienda.md)) |
| Condizioni economiche, scadenze e incassi (voce 1.5) | Scheda azienda → **Economia**: riepilogo (incassato, da incassare, in ritardo), condizione vigente con la quota mensile e lo storico, *Cambia condizione*, scadenziario con stato e incassi di ogni mese, *Registra incasso*, *Storna* (con motivo), correzione o annullamento di una scadenza, soglia di sospensione automatica (anche disattivabile). Pagina **Pagamenti** (tutte le aziende): le scadenze da incassare oppure quelle di un mese, filtro per stato, totali e *Genera le scadenze del mese*. Nell'elenco aziende, accanto allo stato, *In ritardo · N giorni*. Riattivando un'azienda sospesa per mancato pagamento con un arretrato aperto, la console chiede conferma. API: `GET/PUT /api/platform/tenants/{id}/economics/**`: condizione (tariffa per utente, IVA, sconto, mesi gratuiti: una nuova decorrenza non modifica la precedente), scadenza mensile (generata con `POST /api/platform/economics/generate` o a mano, correggibile), incasso (più incassi per scadenza, un eccesso è rifiutato), storno con motivo, soglia di sospensione. Riepilogo per la dashboard: `GET /api/platform/economics/summary?from=AAAA-MM&to=AAAA-MM`; elenco per la pagina Pagamenti: `GET /api/platform/economics/dues?month=AAAA-MM&state=` (senza mese: le scadenze con un residuo). Le aziende non lo vedono mai. Ogni giorno alle 6:15 (ora di Roma) il processo della voce 1.5b genera le scadenze del mese, sospende le aziende in ritardo oltre la soglia (autore «sistema» nel registro; la riattivazione resta manuale e azzera il conteggio del ritardo) e invia un riepilogo email agli amministratori ([ADR 0058](decisioni/0058-processo-giornaliero-pagamenti.md)). |
| Sospendere un'azienda (es. mancato pagamento) | *Sospendi*: tutti i suoi utenti vengono bloccati entro 30 secondi; i dati restano |
| Riattivarla | *Riattiva* |
| Chi ha fatto cosa | *Registro delle operazioni* in fondo alla pagina dell'azienda |

| Creare i ruoli personalizzati di un'azienda | Scheda *Ruoli* della pagina dell'azienda (poi assegnali nel selettore *Ruoli* di ogni utente). Stanno nel database, non in Keycloak: vedi [Ruoli personalizzati](gestione-utenti-e-aziende.md#ruoli-personalizzati-di-unazienda) |
| Rimedio di emergenza (azienda senza amministratori) | scheda *Utenti*, pulsante «Rimedio di emergenza» sulla riga: con conferma assegna il ruolo di sistema. API: `POST /api/platform/tenants/{id}/users/{userId}/emergency-owner` con `{"confirm":true}` |

Il limite di utenti della licenza è applicato: oltre il massimo la console rifiuta nuovi utenti.
L'eliminazione definitiva richiede che l'API possa scrivere sull'archivio S3 degli allegati (stesse
credenziali `CIVIL_BEEFY_ATTACHMENTS_S3_*`, che per questo devono includere `s3:ListBucket` e `s3:DeleteObject`).

## Installazioni esistenti

Al primo deploy con la console:

- **Prepara server** aggiunge al `.env` le voci nuove (`PLATFORM_KEYCLOAK_CLIENT_SECRET`,
  `ADMIN_ALLOWED_IPS`) senza toccare le altre: lancialo **prima** del Deploy (il Deploy si ferma e lo
  ricorda se manca il segreto).
- **Deploy** copia il nuovo realm `piattaforma`, riavvia Keycloak per importarlo e avvia
  `keycloak-setup`, che crea o aggiorna il client di servizio nel realm delle aziende.

Se `keycloak-setup` segnala che l'accesso amministrativo non riesce (utente `admin` eliminato o
password cambiata), crea il client a mano nel realm **civil-beefy**: *Clients → Create client* →
`civil-beefy-platform-admin`, *Client authentication* attivo, solo *Service accounts roles*;
*Credentials*: il segreto del `.env`; *Service accounts roles*: `realm-management` →
`view-users`, `query-users`, `manage-users`; *Client scopes*: aggiungi `kc-admin-api`
come *Default*; *Dedicated scope → Scope*: disattiva *Full scope allowed* e aggiungi gli stessi ruoli.

I ruoli non stanno in Keycloak (ADR 0035): il service account non ha bisogno di altro che della gestione degli utenti.

## In locale

Con `podman-compose up -d` (o `docker compose`) in `infra/docker` il realm `piattaforma` si importa
con un amministratore di prova: `admin.piattaforma` / `piattaforma-demo-2026`. Al primo accesso a
<http://localhost:4200/console> chiede di configurare l'OTP: serve un'app di autenticazione sul telefono.

## Problemi frequenti

| Sintomo | Causa e soluzione |
|---------|-------------------|
| *Accesso amministrativo non consentito da questa rete* | `ADMIN_ALLOWED_IPS` non comprende la rete da cui ti colleghi: aggiungi l'indirizzo nel `.env` e `docker compose up -d caddy` (o svuota la voce) |
| La console dice *Operazione non consentita* | L'utente non ha il ruolo `platform-admin` nel realm `piattaforma` |
| Utenti: *Gestione utenti non configurata* o errore 502 | Client di servizio mancante o segreto diverso dal `.env`: vedi i log `docker compose logs keycloak-setup` e la sezione «Installazioni esistenti» |
| Codice OTP rifiutato | L'orologio del telefono non è sincronizzato; in alternativa, dalla console di Keycloak (realm `piattaforma` → utente → *Credentials*) elimina l'OTP: al prossimo accesso si riconfigura |
| *Raggiunto il numero massimo di utenti* | Aumenta *Utenti massimi* nella licenza o disattiva un utente |

## Guida rapida all'accesso

Per entrare in `https://<dominio>/console` la prima volta e nei giorni successivi. Si entra con un utente del realm Keycloak **`piattaforma`** con il ruolo **`platform-admin`**; dopo un'installazione pulita non esiste nessun utente: il primo si crea a mano in Keycloak, una volta sola.

### Cosa serve

- L'indirizzo dell'applicazione (variabile `APP_DOMAIN`), ad esempio `civilbeefy.duckdns.org`.
- L'utente `admin` di Keycloak e la sua password (`KEYCLOAK_ADMIN` e `KEYCLOAK_ADMIN_PASSWORD`
  nel `.env` della macchina).
- Un telefono con un'app OTP (Google Authenticator, Microsoft Authenticator o simili).

### 1. Crea il tuo utente (solo la prima volta)

1. Leggi la password dell'admin di Keycloak, in SSH sulla macchina:

   ```bash
   grep KEYCLOAK_ADMIN_PASSWORD /opt/civilbeefy/.env
   ```

2. Apri `https://<dominio>/sso/admin` ed entra con l'utente `admin` e quella password.
3. In alto a sinistra scegli il realm **piattaforma**. Non `civil-beefy` e non `master`.
4. **Users → Add user**: nome utente, email, nome e cognome → **Create**.
5. **Role mapping → Assign role → Filter by realm roles** → `platform-admin` → **Assign**.
6. **Credentials → Set password**: una password provvisoria, con **Temporary** attivo.

### 2. Primo accesso alla console

1. Apri `https://<dominio>/console`.
2. Entra con l'utente creato e la password provvisoria.
3. Keycloak chiede di scegliere una **nuova password** di almeno 14 caratteri.
4. Keycloak mostra un **QR code**: inquadralo con l'app OTP e inserisci il codice a 6 cifre.

Da questo momento ogni accesso richiede password e codice OTP.

### Accessi successivi

Apri `https://<dominio>/console`, inserisci utente, password e codice OTP.
La sessione scade dopo 15 minuti di inattività e comunque dopo 8 ore. Dopo 5 tentativi falliti
l'utente viene bloccato per un po'.

### Altri amministratori

Ripeti i passi 3–6 della sezione «Crea il tuo utente» per ognuno: ogni persona ha il proprio
utente e il proprio OTP.

### Se qualcosa non funziona

| Sintomo | Causa e soluzione |
|---------|-------------------|
| La console risponde 401 o 403 dopo il login | All'utente manca il ruolo `platform-admin` nel realm `piattaforma` (passo 5), oppure è stato creato in un altro realm. |
| «Invalid parameter: redirect_uri» | `APP_DOMAIN` nel `.env` della macchina è diverso dall'indirizzo che stai aprendo. |
| Ho perso il telefono con l'OTP | Da `/sso/admin`, realm `piattaforma` → **Users** → l'utente → **Credentials**: elimina l'OTP; al prossimo accesso Keycloak ne chiede uno nuovo. |
| Ho dimenticato la password | Stessa pagina: **Credentials → Reset password**, con **Temporary** attivo. |
| Non entro nemmeno in `/sso/admin` | Se è impostata `ADMIN_ALLOWED_IPS` nel `.env`, console e login degli amministratori rispondono solo da quegli indirizzi. |
| `/sso/admin` non risponde | Controlla Keycloak sulla macchina: `cd /opt/civilbeefy && docker compose ps` e `docker compose logs --tail=80 keycloak`. |

L'utente `admin` del realm `master` **non va eliminato**: lo usa il servizio `keycloak-setup`.
