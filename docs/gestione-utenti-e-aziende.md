# Gestire utenti, ruoli e aziende

Come si amministra un'installazione di Civil Beefy: aziende clienti (tenant), licenze e utenti.

> **Il modo normale è la [console di piattaforma](console-piattaforma.md)** (`https://<dominio>/console`):
> crei l'azienda, la sua licenza e i suoi utenti senza SQL né console di Keycloak. Questa guida spiega
> come è organizzato il sistema e le procedure manuali, utili in emergenza o per operazioni che la
> console non fa (es. chiusura definitiva di un'azienda).

## Come è organizzato

```
Keycloak (realm "civil-beefy")                 Database (PostgreSQL)
  utente ──── attributo tenant_id ─────────▶  tenants (azienda)  ──▶ licenses (piano, funzioni)
        (nessun ruolo: solo identità)                       └──▶ dati dell'azienda (notifiche, allegati…)
                                                           ruoli e permessi (tenant_roles, user_roles)
```

- **Una sola installazione** serve più aziende: ogni utente appartiene a un'azienda tramite
  l'attributo `tenant_id`, e vede **solo** i dati di quell'azienda (Row Level Security).
- I **ruoli** decidono cosa può fare l'utente; la **licenza** dell'azienda decide quali funzioni
  sono incluse (es. l'assistente AI).

## Accedere alla console di Keycloak

- Produzione: `https://<dominio>/sso/admin` · sviluppo: <http://localhost:8180/admin>
- In alto a sinistra scegli il realm **civil-beefy** (non *master*, che serve solo agli amministratori
  di Keycloak).

L'utente `admin` del realm *master* (password nel `.env`) resta: lo usa il servizio `keycloak-setup`
per allineare la configurazione. Gli amministratori della piattaforma stanno nel realm **piattaforma**
([console-piattaforma.md](console-piattaforma.md#primo-accesso-una-volta-sul-server-di-produzione)).

## Utenti

Dalla console di piattaforma: pagina dell'azienda → *Utenti → Nuovo utente* (il `tenant_id` si
assegna da solo). A mano, nella console di Keycloak:

### Aggiungere un utente

1. **Users → Add user**: email (è anche lo username: il realm usa l'email come nome di accesso, [ADR 0045](decisioni/0045-email-come-nome-di-accesso.md)), nome, cognome. Spunta *Email verified*
   se l'indirizzo è sicuro. **Create**.
2. Scheda **Attributes**: `tenant_id` = l'id dell'azienda (vedi «Aziende» sotto). **Save**.
   Senza `tenant_id` l'utente entra ma non vede dati.
3. **Nessun ruolo in Keycloak**: i ruoli si assegnano dalla pagina Utenti dell'azienda o dalla console di
   piattaforma (stanno nel database). Senza ruoli l'utente entra ma non ha permessi.
4. Scheda **Credentials → Set password**: password provvisoria con **Temporary** attivo: al primo
   accesso l'utente la cambia.
   In alternativa, con l'SMTP configurato in *Realm settings → Email*: scheda **Details → Credential
   reset / Send email** con l'azione *Update Password*: l'utente sceglie la password da solo.

### Operazioni frequenti

| Cosa | Dove |
|------|------|
| Password dimenticata | l'utente usa «Password dimenticata?» nella pagina di accesso (serve l'SMTP), oppure *Credentials → Reset password* |
| Utente bloccato dopo troppi tentativi | *Users →* utente *→* interruttore **Enabled** / messaggio «temporarily locked» → sblocca |
| Sospendere un utente (es. uscito dall'azienda) | *Details →* **Enabled** spento: non può più accedere, i dati restano |
| Cambiare ruoli | Non da Keycloak: pagina Utenti dell'azienda (selettore multiplo «Ruoli») o scheda Utenti della console di piattaforma. Vale entro 60 secondi |
| Chi ha fatto accesso e quando | *Events → User events* (conservati 90 giorni) |
| Disconnettere un utente subito | *Users →* utente *→ Sessions → Sign out* |
| Autenticazione a due fattori | *Details → Required user actions → Configure OTP* (app come Google Authenticator) |
| Accesso con passkey (facoltativo) | l'utente la aggiunge da solo: nell'app *Profilo → Aggiungi una passkey* (o console account → *Sicurezza dell'utente*); la password resta valida. Dispositivo perso: *Users →* utente *→ Credentials →* elimina la passkey ([ADR 0026](decisioni/0026-passkey-facoltativa.md)) |

## Gestione degli utenti da parte dell'azienda

L'amministratore dell'azienda (ruolo `admin`, permesso `users:manage`) gestisce da solo i propri utenti
dalla pagina **Utenti** dell'app, senza passare dalla console di piattaforma:

- **Invita utente**: nome, cognome, email (è il nome con cui accede: unica in tutta la piattaforma, non solo nell'azienda) e ruoli (anche più d'uno: i permessi sono l'unione; il
  selettore elenca i ruoli dell'azienda dal database: di sistema, standard e personalizzati). L'utente riceve un'email con un link, valido 72 ore, per
  scegliere la password; *Reinvia invito* ne manda uno nuovo. Serve l'SMTP del server (`SMTP_*` nel
  `.env`, vedi [deploy](deploy-cloud.md#12-email-delle-notifiche-facoltativo)): senza, l'invito dà
  errore e l'utente va invitato dalla console con una password provvisoria.
- **Importa da file** (roadmap 2.11): carica un Excel (`.xlsx`) o un CSV con le persone da invitare. Il file si
  legge nel browser e non viene caricato. L'associazione delle colonne (email, nome e cognome separati o in una
  colonna, ruolo) e dei valori della colonna del ruolo ai ruoli dell'azienda la propone **solo
  l'assistente**, da solo al caricamento del file («Chiedi di nuovo all'assistente» la rifà); senza assistente nel
  piano, o se non risponde, i menu restano vuoti e si associa a mano. Al fornitore IA vanno i titoli delle colonne,
  la **forma** di tre righe di esempio (maiuscole `X`, minuscole `x`, cifre `9`: «Mario Rossi» diventa «Xxxxx
  Xxxxx», nessun dato vero, la riduzione avviene già nel browser), i valori della colonna del ruolo solo se sono
  mansioni ripetute (mai una colonna di nomi) e i nomi dei ruoli dell'azienda; mai l'intero file. La chiamata conta
  nella quota mensile e nel registro dei consumi. Se l'assistente riesce, si va dritti al passo «Controlla»
  («Cambia le colonne» permette di correggere l'associazione); il passo delle colonne si vede subito solo se
  l'assistente non c'è o non risponde. Le righe in cui il nome ha più parole e il cognome manca («Mario Rossi»
  nella colonna del nome) le divide il codice, riga per riga, sui dati veri.

  Nel passo «Controlla» ogni cella si può correggere e **il ruolo si sceglie, si cambia o si assegna riga per
  riga** (c'è anche «Assegna un ruolo alle righe senza ruolo»); una riga senza ruolo non viene creata. Il nome
  utente mancante si genera come `nome.cognome` (con un numero se è già preso). Ogni riga ha uno stato a inizio riga
  (voce 2.11d): **Da creare**, **Già presente**, **Da correggere** o **Scartata**. In cima, i numeri di ogni gruppo
  sono anche filtri, e una casella **Cerca nelle righe** filtra per nome, cognome, email e ruolo del file. Le persone
  con un'email già presente nell'azienda (per esempio caricando lo stesso file più volte) non sono un errore: vanno
  nel gruppo «Già presenti», con i ruoli che hanno oggi, e non vengono importate. I problemi (campo mancante, email
  non valida o ripetuta nel file, ruolo da scegliere) si vedono **sotto la cella da correggere**, bordata di rosso;
  le righe da correggere non vengono create; il piano limita i posti. Alla conferma (voce 2.11c) tutte le righe partono in **una sola** richiesta,
  `POST /api/users/imports` (al massimo 200 righe per volta dal browser, 500 per il server): il server verifica una
  volta i ruoli assegnabili e i posti del piano, salva l'importazione (`user_imports`, `user_import_rows`), risponde
  subito e crea gli utenti **in background**, quattro alla volta per tutta l'istanza, **senza mandare l'email
  d'invito** (stessi controlli, stessa scheda in Maestranze e stesso audit dell'invito singolo). Le righe oltre i
  posti del piano vanno in errore senza toccare il provider. La finestra si chiude subito e la pagina apre la
  scheda **Importazioni**: lo storico (ultime 50) mostra l'avanzamento, si aggiorna da solo finché un'importazione
  è in corso e, aprendo una riga, dice per ogni persona se è stata creata o il motivo dell'errore (per esempio email
  già usata), con il CSV delle righe non importate da correggere e reimportare. Un'importazione rimasta in corso per
  più di un'ora (riavvio del server) si chiude con le righe in attesa in errore, da reimportare.
- **Inviti** (voce 2.11c): la colonna «Invito» dice quando è partita l'ultima email d'invito o «Da inviare» (dal
  registro `audit_utenti`: `user.invite` con `emailSent`, `user.reinvite`). Si manda per riga («Invia invito» /
  «Reinvia invito») o a più persone insieme: si selezionano le righe (anche «Seleziona chi non ha l'invito») e
  «Invia invito» le manda quattro alla volta, dicendo alla fine quante sono partite e quali no. Anche «Invita
  utente» può creare l'utente senza email (casella «Manda subito l'email d'invito», `sendInvite: false`).
- **Elenco** (voce 2.11c): ordinato per gerarchia, dal ruolo più alto al più basso (Amministratore, Proprietà,
  Manager, Amministrativo, Capocantiere, Caposquadra, Operaio, Subappaltatore/Cottimista, poi i ruoli
  personalizzati e chi non ha ruoli; conta il ruolo più alto, a parità cognome e nome); barra **Cerca** su tutta la
  riga (nome, email, ruoli, stato, invito; più parole devono esserci tutte); **paginazione** da 20, 50 o 100 utenti
  per pagina, scelta ricordata nel browser (`civil-beefy.utenti.pagina`). Tornando sulla scheda «Utenti» l'elenco si
  rilegge sempre, così compaiono gli utenti appena importati; «Importazioni» si rilegge a ogni apertura. Ricerca, ordine e pagine si fanno nel
  browser: l'elenco viene già intero dal provider di identità (al massimo 1000 utenti per azienda).
- **Cambia ruoli**: selettore multiplo, salvato nel database (`user_roles`) con le regole dei ruoli dell'azienda
  (sotto): nessuna escalation, l'ultimo titolare del ruolo di sistema resta. I permessi si applicano dal prossimo
  accesso o rinnovo della sessione (la cache dei permessi si espelle subito: la revoca vale entro 60 secondi).
- **Disattiva / riattiva**: l'utente non può più accedere e le sue sessioni si chiudono subito; i dati
  restano. Ripetere l'operazione non ha effetti. Un amministratore non può disattivarsi né togliersi il
  ruolo, e l'azienda deve avere sempre almeno un amministratore attivo.
- Il numero di utenti è limitato dal piano (`maxUsers`, gli utenti disattivati contano): oltre, errore 409.
- Ogni operazione è registrata (tabella `audit_utenti`, mai password). Dettagli: [ADR 0027](decisioni/0027-gestione-utenti-da-parte-dell-azienda.md).

## Ruoli personalizzati di un'azienda

Dalla console di piattaforma, nella pagina dell'azienda, scheda **Ruoli**: l'amministratore di
piattaforma crea ruoli propri dell'azienda scegliendo i **permessi** (combinazioni di quelli esistenti),
per chi non rientra nei ruoli base. Flusso: crea l'azienda → crea i ruoli → crea gli utenti → assegna i
ruoli (selettore **Ruoli** dell'utente: un ruolo base più, a piacere, quelli personalizzati).

- Il nome è di 2-40 caratteri tra minuscole, cifre e trattini. **Dalla voce 2.6 i ruoli personalizzati e le loro
  assegnazioni stanno nel database** (`tenant_roles`, `user_roles`), non più nei ruoli compositi di Keycloak: la
  console scrive solo lì (origine `platform_admin` nel registro dei ruoli). I tutti i ruoli (di sistema, standard e personalizzati) stanno nel database; Keycloak non ha ruoli.
- **I permessi vengono solo dal database**: un utente senza assegnazioni non ha permessi, anche se il suo token porta ruoli (il claim `roles` non conta); il rimedio è assegnargli un ruolo dalla pagina Utenti o dalla console. Revocare un ruolo vale entro 60 secondi (cache), senza attendere il rinnovo del token.
- Un ruolo creato dalla console esiste solo nel database e compare nel selettore della pagina Utenti dell'azienda
  (dalla voce 2.7 `/api/users` legge e scrive sul database).
- Un ruolo ancora assegnato non si cancella (errore 409): toglilo prima dagli utenti.
- **Rimedio di emergenza**: se l'azienda non ha più nessuno che possa amministrarla, nella scheda *Utenti* il
  pulsante «Rimedio di emergenza» (con conferma) rende un utente titolare del ruolo di sistema. Solo aggiunge: non
  toglie nessuno; è registrato come `role.emergency-owner` e in `audit_ruoli` con origine `platform_admin`.
- Dalla console si può togliere il ruolo di sistema, ma l'ultimo titolare resta (409).
- Il piano dell'azienda prevale: un ruolo non concede ciò che la licenza esclude.
- Ogni modifica va nel registro delle operazioni (nome e permessi, mai dati degli utenti). Dettagli: [ADR 0025](decisioni/0025-ruoli-personalizzati-per-azienda.md).

## Ruoli standard di ogni azienda (ADR 0035)

Alla creazione di un'azienda (e, all'avvio, per quelle esistenti) si predispongono in `tenant_roles` il ruolo di
sistema e i modelli standard sotto. I ruoli dell'azienda sono **sette, più l'Amministratore di Sistema**:

- **Amministratore di Sistema** (`admin`, di sistema): è il primo utente fornito all'azienda; ha tutto il catalogo, calcolato, non si
  modifica e non si elimina. È l'unico ad avere `roles:manage` per impostazione.
- **Proprietà, Manager, Amministrativo, Capocantiere, Caposquadra, Operaio, Subappaltatore / Cottimista**:
  modelli standard, personalizzabili dall'azienda (restano «standard», non si eliminano).

**Gerarchia.** I ruoli stanno su livelli (0 = in cima; più ruoli possono dividere un livello), mostrati e
modificabili dallo schema in cima alla pagina «Permessi per ruolo» (trascinamento o pulsanti) e salvati con
`PUT /api/roles/hierarchy` (colonna `tenant_roles.hierarchy_level`, V19). Predefinita: Proprietà, Amministrativo,
Manager, Capocantiere, Caposquadra, Operaio e Subappaltatore / Cottimista (stesso livello). L'Amministratore di Sistema
ne sta **fuori** (ha tutto il catalogo e non dipende da nessuno: `hierarchyLevel` è `null`, e `PUT /api/roles/hierarchy` lo rifiuta).
Lo schema è un organigramma: un livello per riga, collegamenti tra i livelli, catena evidenziata al passaggio del mouse.
Finché l'azienda non la salva vale la predefinita; i ruoli personalizzati nascono al livello di Operaio. È
organizzativa: non cambia i permessi di nessun ruolo.

Il ruolo **Responsabile** è stato tolto dai modelli: le aziende nuove non lo hanno; in quelle esistenti resta
visibile finché ha utenti (come Operatore e Consultazione), poi sparisce dall'elenco.

I vecchi ruoli base Operatore (`operator`) e Consultazione (`viewer`) **non esistono più**: non si creano per le nuove
aziende. Se in un'azienda esistente qualche utente li ha ancora, restano visibili (per riassegnarli) finché hanno
utenti, poi la pagina «Permessi per ruolo» e il selettore dei ruoli li nascondono.

### Permessi per voce di menu: «vede» e «consultazione / modifica»

Ogni voce di menu e sottomenu con una pagina ha **due permessi**, `<chiave>:view` e `<chiave>:edit` (l'elenco è
`VociMenu.java`, la stessa chiave è in `core/layout/menu.config.ts`): per esempio `cantieri-elenco:view`,
`maestranze-ore:edit`. Nella pagina «Permessi per ruolo» ogni voce è una riga: la **casella** dice se il ruolo la vede,
la **scelta accanto** (Consultazione / Modifica) dice cosa può fare. «Modifica» implica «Consultazione»; togliere la casella
toglie anche la modifica. Finché il modulo di una voce non esiste i due permessi decidono solo cosa mostra il menu
(«solo interfaccia»); il controllo vero arriva, nel backend, con ogni modulo. Le voci che hanno già un endpoint
(Utenti, Permessi per ruolo, Comunicazioni, Assistente, Foto di cantiere) restano legate ai loro permessi
(`users:manage`, `roles:manage`, `notifications:send`, `assistant:use`, `attachments:read`/`write`).

I permessi `management:view`, `site:coordinate`, `site:work`, `site:view` e `site:team` sono **sostituiti** dalle voci di menu:
il riconciliatore li toglie dai ruoli (un ruolo personalizzato non riceve le voci nuove da solo: vede la differenza e
decide, come per ogni modello).

I permessi dei ruoli operativi sono una bozza, da confermare modulo per modulo (`ModelliRuolo.java`). «Area» = gruppo di
voci in `VociMenu.Area`: **Direzione** (Home, Fatture manutenzioni, Contabilità), **Coordinamento** (personale, subappalto,
elenco, richieste, inventario, noleggi, parco, segnalazioni, lista da fare, archivio rapportini, materiali, DDT, indagine,
contratti, stazione appaltante), **Lavoro** (le mie ore, ferie, carica DDT, materiale usato), **Squadra** («La mia
squadra»), **Cantiere** (cantieri e scheda, ore attrezzature, gasolio, rapportino del giorno, richieste di offerta, Gantt e WBS).

| Ruolo (codice, modello) | Permessi del modello |
|---|---|
| Proprietà (`proprieta`, v4) | tutte le voci di menu in **Modifica**, `users:manage`, `notifications:send`, `assistant:use`, `attachments:write`; non `roles:manage` |
| Manager (`manager`, v6) | Direzione, Coordinamento e Cantiere in Modifica |
| Amministrativo (`amministrativo`, v8) | Direzione in Modifica; elenco personale in Modifica con il costo della settimana ed elenco cantieri in Consultazione (1.12h); in Consultazione DDT, materiali, parco, inventario e noleggi; prezzo del gasolio |
| Capocantiere (`capocantiere`, v6) | Coordinamento e Cantiere in Modifica, `users:manage` (gestisce gli utenti, ma può dare solo ruoli fatti di permessi che ha già), SAL e liste in economia dei suoi cantieri |
| Caposquadra (`caposquadra`, v5) | Lavoro e Squadra in Modifica, Cantiere in Consultazione |
| Operaio (`operaio`, v5) | Lavoro in Modifica, Cantiere in Consultazione |
| Subappaltatore / Cottimista (`subappaltatore`, v2) | nessuno, finché non si decide cosa può fare |

## Ruoli e assegnazioni dell'azienda (voce 2.5)

L'amministratore dell'azienda gestisce **i ruoli e le assegnazioni della propria azienda** con `roles:manage`
([ADR 0035](decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md), sezioni 6 e 9), assegnato per impostazione
**solo al ruolo di sistema** (`admin`, «Amministratore»): il Manager del modello non lo ha. Un'azienda può concederlo a un
altro ruolo personalizzando quel ruolo, ma chi lo ha senza essere titolare del ruolo di sistema **non può assegnarlo né
toglierlo**. La schermata arriva con la voce 2.7; le API sono già pronte:

| Metodo e URL | Cosa fa |
|---|---|
| `GET /api/roles` | ruoli dell'azienda con permessi, tipo (`system`, `standard`, `custom`), `customized`, `version`, utenti assegnati |
| `GET /api/roles/permissions` | catalogo con `grantable`: se chi chiama può concederlo ora (lo ha e il piano lo include) |
| `GET /api/roles/assignments` | ruoli di ogni utente (solo `sub` e codici) |
| `POST /api/roles` | crea un ruolo personalizzato (`code`, `label`, `permissions`, `dataScope`) |
| `PUT /api/roles/{code}` | sostituisce etichetta, permessi e ambito; un ruolo standard diventa `customized`; `version` opzionale (409 se obsoleta); il ruolo di sistema non si modifica (409) |
| `DELETE /api/roles/{code}` | elimina un ruolo personalizzato non assegnato (409 se assegnato, standard o di sistema); ripetuto → 204 |
| `PUT` / `DELETE /api/roles/{code}/users/{userId}` | assegna / toglie il ruolo a un utente (`sub`); idempotenti → 204 |

Regole, tutte nel backend: **nessuna escalation** (si aggiunge a un ruolo o si assegna solo ciò che si ha; togliere è
sempre ammesso); un permesso che il piano esclude non si può aggiungere a un ruolo (400); **almeno un titolare** del
ruolo di sistema (409), controllato nella stessa transazione con un blocco di riga sull'azienda; i permessi implicati
(modificare implica vedere) si salvano insieme. «Titolare» = assegnazione nel database, **senza guardare se l'utente è
attivo** nel provider: se l'ultimo titolare viene disattivato, il rimedio è la console (voce 2.6). Ogni scrittura va in
`audit_ruoli` con origine `tenant_admin` (fissa) e `sub` di chi agisce, e le assegnazioni anche in `audit_utenti`;
nessun nome, email o password. La cache dei permessi si espelle dopo il commit. Finché l'azienda (o la console, voce 2.6) non ha scritto
con queste API. Le aziende che
hanno già il Manager v1 con `roles:manage` lo perdono con il riconciliatore dei modelli (voce 2.8), se non
personalizzato.

**Aggiornamento dei modelli (voce 2.8).** Quando un modello di ruolo standard sale di versione, il riconciliatore
(all'avvio del server, oppure dalla console: scheda Ruoli dell'azienda, «Modelli di ruolo», con anteprima e conferma)
aggiorna i ruoli **non personalizzati** e registra `template.upgrade`. Un ruolo standard che l'azienda ha
**personalizzato** non cambia mai da solo: nella pagina «Permessi per ruolo» compare la differenza con la nuova versione
(permessi che riceverebbe e perderebbe) e chi ha `roles:manage` sceglie **Applica il modello** (il ruolo torna al modello
e non è più personalizzato; vale la regola «nessuna escalation») oppure **Ignora questa versione** (la scelta si ricorda:
la differenza non viene riproposta fino alla versione successiva). Un permesso nuovo del catalogo non entra mai da solo in
un ruolo; uno tolto dal catalogo si cancella dai ruoli. I ruoli standard non si eliminano.

## Ruolo di sistema e permessi

| Ruolo | Etichetta nell'app | Permessi |
|-------|--------------------|----------|
| `admin` | Amministratore | tutto il catalogo: comunicazioni ai dipendenti, assistente, gestione utenti, allegati e tutte le voci di menu. È il primo utente fornito all'azienda |

Gli altri ruoli sono i modelli standard e i ruoli personalizzati (sopra). I permessi di ogni ruolo stanno nel database
(`tenant_roles`, `tenant_role_permissions`); i modelli standard nel codice (`ModelliRuolo`). Keycloak non assegna
ruoli: il significato lo decide l'applicazione (così il provider di identità resta sostituibile). Ogni entità di
dominio che introduce un endpoint nuovo dichiara il `Permesso` nel catalogo (`ContributoCatalogo`) e lo aggiunge ai modelli giusti.

### Aggiungere un nuovo ruolo standard

Un ruolo che deve esistere in ogni azienda è un **modello**: si aggiunge in `ModelliRuolo` (backend, con una `versione`)
e il riconciliatore lo propaga (voce 2.8). Un ruolo solo per un'azienda si crea dalla pagina dei ruoli o dalla console,
senza toccare il codice né Keycloak. Un nuovo **permesso** si dichiara con un `ContributoCatalogo` del modulo e si
aggiunge ai modelli che lo devono avere.

## Aziende (tenant)

Dalla console di piattaforma: *Aziende → Nuova azienda*, poi licenza, sospensione e riattivazione
nella pagina dell'azienda. Le procedure SQL qui sotto restano per emergenze e per la chiusura
definitiva.

Ogni azienda cliente è una riga in `tenants` con una licenza in `licenses`. L'azienda demo
(`00000000-0000-7000-8000-00000000de00`) la crea l'API da sola se `DEMO_ENABLED=true`.

### Creare un'azienda

Sulla macchina di produzione, dalla cartella `/opt/civilbeefy`, apri il database come amministratore:

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d civil_beefy'
```

Poi, sostituendo nome, sigla e licenza:

```sql
WITH nuova AS (
  INSERT INTO tenants (id, name, slug, kind)
  VALUES (gen_random_uuid(), 'Rossi S.r.l.', 'rossi', 'customer')
  RETURNING id
)
INSERT INTO licenses (id, tenant_id, plan, max_users, features, ai_quota_monthly, valid_from, valid_until)
SELECT gen_random_uuid(), id, 'standard', 50, '[]'::jsonb, 0, now(), NULL
FROM nuova
RETURNING tenant_id;
```

- `slug`: sigla unica, minuscola, senza spazi.
- `features`: funzioni incluse, es. `'["aiAssistant"]'::jsonb` per l'assistente AI (con
  `ai_quota_monthly` = richieste al mese).
- `valid_until`: `NULL` = senza scadenza, oppure es. `'2027-12-31'`.
- Il comando stampa l'**id dell'azienda** (`tenant_id`): è il valore da mettere nell'attributo
  `tenant_id` dei suoi utenti in Keycloak. Esci con `\q`.

Elenco delle aziende: `SELECT id, name, slug, status FROM tenants ORDER BY name;`

### Cambiare piano, sospendere, chiudere

```sql
-- Aggiungere l'assistente AI
UPDATE licenses SET features = '["aiAssistant"]'::jsonb, ai_quota_monthly = 500 WHERE tenant_id = '<id>';

-- Sospendere (es. mancato pagamento). L'app non blocca ancora l'accesso in base allo stato:
-- disattiva anche gli utenti dell'azienda in Keycloak (Enabled spento)
UPDATE tenants SET status = 'suspended' WHERE id = '<id>';

-- Chiudere a fine contratto: cancella TUTTI i dati dell'azienda (fai prima un backup / un'esportazione)
DELETE FROM tenants WHERE id = '<id>';
```

Dopo la chiusura elimina anche gli utenti dell'azienda in Keycloak (*Users*, cerca per attributo
`tenant_id`). Per gli aspetti GDPR vedi [privacy-gdpr.md](privacy-gdpr.md).

### Un amministratore per azienda

Un utente con ruolo `admin` è amministratore **della propria azienda** nell'app (comunicazioni ai
dipendenti, ecc.), non dell'installazione. Gli utenti in Keycloak però li crea chi gestisce
l'installazione: l'amministratore di un'azienda non ha accesso alla console di Keycloak, perché
vedrebbe anche gli utenti delle altre aziende.

### In futuro

- Per i clienti più grandi: un **realm** o un'**installazione dedicata** per cliente,
  con il loro amministratore e, se serve, l'accesso con l'account aziendale (Microsoft Entra ID,
  Google Workspace) tramite *Identity providers* di Keycloak.

## Allineamento dei ruoli al database (transizione, ADR 0035 voce 2.4)

Nella scheda di un'azienda, scheda **Ruoli**, la sezione «Allineamento dei ruoli al database» copia nel
database i ruoli personalizzati e le assegnazioni dei ruoli degli utenti che oggi vivono nel provider di identità.
Si usa **prima l'anteprima**, poi **Applica**. È sicuro ripeterlo: aggiunge e riallinea, non cancella nulla (le
assegnazioni presenti solo nel database sono solo contate) e non modifica il provider.

- **Conflitti di nome**: un ruolo personalizzato che si chiama come un ruolo standard (es. `manager`) non si
  importa, né si importano le sue assegnazioni: va rinominato nella console prima di ripetere.
- **Permessi sconosciuti** e **ruoli assegnati ma assenti nel database** sono elencati nel rapporto.
- Finché le scritture sui ruoli vanno ancora al provider (fino alle voci 2.5–2.9), conviene ripetere
  l'allineamento dopo ogni modifica dei ruoli nella console.

## Pagina «Permessi per ruolo» e utenti con più ruoli (voce 2.7)

Chi ha `roles:manage` (per impostazione il ruolo di sistema) trova nel menu **Utenti → Permessi per ruolo** la pagina
dei ruoli dell'azienda (`/utenti/permessi`, API `/api/roles`):

- **Elenco**: tutti i ruoli (di sistema, standard, personalizzati) con origine e numero di utenti.
- **Editor**: i permessi sono raggruppati per modulo e livello (vedere, modificare, approvare, gestire) a partire dal
  catalogo. Scegliere «modificare» seleziona anche «vedere»; togliere «vedere» toglie anche «modificare». Non si
  vedono i permessi che il piano dell'azienda esclude (restano visibili, per poterli togliere, se il ruolo li ha già);
  quelli che chi agisce non possiede sono disattivati. I permessi «solo menu» decidono solo cosa compare nel menu.
- **Regole**: il ruolo di sistema è in sola lettura (ha tutto il catalogo); i ruoli standard si personalizzano ma non si
  eliminano; un ruolo assegnato a degli utenti non si elimina (409). La pagina mostra il testo che l'API restituisce per
  403 (permessi che non hai) e 409 (ruolo assegnato, modifica concorrente, ultimo titolare).
- **Tempi**: la pagina avverte che le modifiche valgono dal prossimo accesso o rinnovo e che, nella transizione, contano
  ancora i ruoli base.

Nella pagina **Utenti** l'elenco mostra i ruoli di ciascuno (dal database) e il selettore è multiplo: la regola «al più un
ruolo d'account e uno di sito» è abolita. Un'azienda nuova nasce con il primo amministratore (`<sigla>.admin`) già
titolare del ruolo di sistema nel database, con audit `platform_admin`.
