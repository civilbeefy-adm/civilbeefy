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
        └──── ruoli: admin / operator / viewer              └──▶ dati dell'azienda (notifiche, allegati…)
               (+ ruoli di sito, se un verticale ne aggiunge)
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

1. **Users → Add user**: username (es. `mario.rossi`), email, nome, cognome. Spunta *Email verified*
   se l'indirizzo è sicuro. **Create**.
2. Scheda **Attributes**: `tenant_id` = l'id dell'azienda (vedi «Aziende» sotto). **Save**.
   Senza `tenant_id` l'utente entra ma non vede dati.
3. Scheda **Role mapping → Assign role → Filter by realm roles**: scegli un ruolo d'account tra `admin`,
   `operator`, `viewer` (ruoli d'azienda) (ruoli d'azienda); gli eventuali ruoli di sito di un verticale
   si assegnano allo stesso modo: al più **uno per gruppo**, quindi un ruolo d'account e, se serve, un ruolo di sito insieme. **Assign**.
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
| Cambiare ruoli | *Role mapping*: togli il vecchio (*Unassign*), assegna il nuovo (un ruolo d'account e uno di sito al massimo). Vale dal prossimo accesso. Dalla console di piattaforma: selettore multiplo «Ruoli» dell'utente, con la stessa regola |
| Chi ha fatto accesso e quando | *Events → User events* (conservati 90 giorni) |
| Disconnettere un utente subito | *Users →* utente *→ Sessions → Sign out* |
| Autenticazione a due fattori | *Details → Required user actions → Configure OTP* (app come Google Authenticator) |
| Accesso con passkey (facoltativo) | l'utente la aggiunge da solo: nell'app *Profilo → Aggiungi una passkey* (o console account → *Sicurezza dell'utente*); la password resta valida. Dispositivo perso: *Users →* utente *→ Credentials →* elimina la passkey ([ADR 0026](decisioni/0026-passkey-facoltativa.md)) |

## Gestione degli utenti da parte dell'azienda

L'amministratore dell'azienda (ruolo `admin`, permesso `users:manage`) gestisce da solo i propri utenti
dalla pagina **Utenti** dell'app, senza passare dalla console di piattaforma:

- **Invita utente**: nome, cognome, email, nome utente e ruoli (anche più d'uno: i permessi sono l'unione; il
  selettore elenca i ruoli dell'azienda dal database: di sistema, standard e personalizzati). L'utente riceve un'email con un link, valido 72 ore, per
  scegliere la password; *Reinvia invito* ne manda uno nuovo. Serve l'SMTP del server (`SMTP_*` nel
  `.env`, vedi [deploy](deploy-cloud.md#9-email-delle-notifiche-facoltativo)): senza, l'invito dà
  errore e l'utente va invitato dalla console con una password provvisoria.
- **Cambia ruoli**: selettore multiplo, salvato nel database (`user_roles`) con le regole dei ruoli dell'azienda
  (sotto): nessuna escalation, l'ultimo titolare del ruolo di sistema resta. I permessi si applicano dal prossimo
  accesso o rinnovo della sessione; **finché la sorgente è `ibrido` il token porta solo i ruoli base**: al provider va
  un solo ruolo base (il più alto tra `admin`, `operator`, `viewer` che l'utente ha; senza nessuno dei tre `viewer`), gli
  altri ruoli contano nel database e diventano effettivi con la voce 2.9.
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
  console scrive solo lì (origine `platform_admin` nel registro dei ruoli). I ruoli base (`admin`, `operator`,
  `viewer`) restano sul provider; l'elenco utenti mostra quelli personalizzati dal database.
- **Finché la sorgente dei permessi è `ibrido`** il token concede ancora ciò che i compositi di Keycloak gli
  hanno già dato: togliere un ruolo o restringerne i permessi dalla console vale subito per il database ma **non
  revoca** ciò che il token porta fino al suo rinnovo e fino al passaggio a `db` (voce 2.9). Per bloccare subito
  una persona, *disattivala* (chiude le sessioni). Ogni differenza compare nella metrica
  `civilbeefy.permessi.differenze` ed è attesa; prima di passare a `db` si rilancia il backfill e si riporta a zero.
- **Passaggio a `db`** (voce 2.9): è un interruttore di produzione (`SORGENTE_PERMESSI=db`, vedi `docs/deploy-cloud.md`). Con `db` valgono solo ruoli e assegnazioni del database: un utente senza assegnazioni non ha permessi, anche se il suo token porta ruoli; il rimedio è assegnargli un ruolo dalla pagina Utenti o dalla console. Revocare un ruolo vale entro 60 secondi (cache), senza attendere il rinnovo del token.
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
sistema e i modelli standard sotto. I ruoli dell'azienda sono **otto, più l'Amministratore**:

- **Amministratore** (`admin`, di sistema): è il primo utente fornito all'azienda; ha tutto il catalogo, calcolato, non si
  modifica e non si elimina. È l'unico ad avere `roles:manage` per impostazione.
- **Proprietà, Manager, Responsabile, Amministrativo, Capocantiere, Caposquadra, Operaio, Subappaltatore / Cottimista**:
  modelli standard, personalizzabili dall'azienda (restano «standard», non si eliminano).

Operatore (`operator`) e Consultazione (`viewer`) **non sono più ruoli dell'azienda**: restano solo come ruoli base
tecnici del provider di identità, finché i permessi possono arrivare dal token e per il backfill (fino alla voce 2.10).
La pagina «Permessi per ruolo» e il selettore dei ruoli nella pagina Utenti li nascondono, a meno che qualche utente li
abbia ancora (per poterlo riassegnare).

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
| Proprietà (`proprieta`, v1) | tutte le voci di menu in **Modifica**, `users:manage`, `notifications:send`, `assistant:use`, `attachments:write`; non `roles:manage` |
| Manager (`manager`, v3) | Direzione, Coordinamento e Cantiere in Modifica |
| Responsabile (`responsabile`, v2) | Direzione in Consultazione; Coordinamento e Cantiere in Modifica |
| Amministrativo (`amministrativo`, v2) | Direzione in Modifica |
| Capocantiere (`capocantiere`, v2) | Coordinamento e Cantiere in Modifica, `users:manage` |
| Caposquadra (`caposquadra`, v2) | Lavoro e Squadra in Modifica, Cantiere in Consultazione |
| Operaio (`operaio`, v2) | Lavoro in Modifica, Cantiere in Consultazione |
| Subappaltatore / Cottimista (`subappaltatore`, v2) | nessuno, finché non si decide cosa può fare |
| Operatore (`operator`, v2), Consultazione (`viewer`, v1): base tecnici, nascosti | come i ruoli base (sotto) |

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
con queste API il backfill dal provider riallinea normalmente; **dopo la prima scrittura** il database prevale e il
backfill aggiunge solo i ruoli nuovi (non ricrea i ruoli eliminati né rimette le assegnazioni tolte). Le aziende che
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

## Ruoli

| Ruolo | Etichetta nell'app | Permessi |
|-------|--------------------|----------|
| `admin` | Amministratore | tutto: comunicazioni ai dipendenti, assistente, gestione utenti, allegati e tutte le voci di menu. È il primo utente fornito all'azienda |
| `operator` | Operatore | usare l'assistente, consultare e modificare gli allegati, voci di menu di chi lavora in cantiere (modifica) e di consultazione del cantiere (vedere) |
| `viewer` | Consultazione | consultare gli allegati |

Sono i **ruoli base tecnici** del provider di identità (non i ruoli dell'azienda, vedi sopra): con le sorgenti `claim`
e `ibrido` i permessi delle voci di menu per questi ruoli vengono da `Ruolo.vociDiMenu()`.

I permessi esatti di ogni ruolo sono in `Ruolo` (backend, `apps/api/.../accesso/Ruolo.java`): Keycloak
assegna solo il ruolo, il significato lo decide l'applicazione (così il provider di identità resta
sostituibile). Ogni entità di dominio che introduce un endpoint nuovo aggiunge i `Permesso` giusti ai ruoli giusti.

### Aggiungere un nuovo ruolo

È una **modifica al software**, non solo a Keycloak, perché il backend deve sapere cosa permette:

1. `infra/keycloak/realm/civil-beefy-realm.json`: aggiungi il ruolo in `roles.realm`.
2. `apps/api/.../accesso/Ruolo.java`: nuovo valore con i suoi permessi (`Permesso`).
3. `apps/web/src/app/core/profilo/profilo.service.ts`: etichetta in `ROLE_LABELS`.
4. Documentazione: questa tabella e `infra/keycloak/README.md`.
5. Nelle installazioni già avviate il realm non si reimporta: crea il ruolo anche dalla console
   (*Realm roles → Create role*, stesso nome).

Lo stesso vale per un nuovo **permesso** su un ruolo esistente (solo passi 2–4).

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
