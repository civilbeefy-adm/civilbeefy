# ADR 0035 — Ruoli e permessi configurabili per azienda, definiti nel database

- Stato: **accettata** (2026-12-04) con **D1 come raccomandato**: le assegnazioni utente → ruolo stanno nel database.
  Le questioni D2–D7 sono state decise accettando le raccomandazioni (sezione «Da decidere»).
  Voce 2.5 (API dell'azienda): vedi «Esito della voce 2.5» in fondo.
- Data: 2026-12-04
- **Supera in parte** l'[ADR 0025](0025-ruoli-personalizzati-per-azienda.md) (dove vivono i ruoli
  personalizzati e come i permessi arrivano all'API) e ne integra l'[ADR 0027](0027-gestione-utenti-da-parte-dell-azienda.md)
  (l'assegnazione dei ruoli passa dal database; il resto di quell'ADR resta).
- Voci di roadmap: 2.1–2.10

## Contesto

Civil Beefy è un prodotto multi-tenant rivenduto. Vogliamo che ruoli e permessi si configurino senza
rilasciare software nuovo, in modo robusto e scalabile. Oggi:

- i ruoli base (`Ruolo`: `admin`, `operator`, `viewer`) e la loro mappa sui `Permesso` sono costanti nel codice;
- i ruoli personalizzati (ADR 0025) sono ruoli compositi del client Keycloak `civil-beefy-ruoli`, nome
  `<slug>.<nome>`, creati dalla console di piattaforma; i permessi arrivano nel claim `roles` del token,
  senza tabelle nel database;
- l'amministratore dell'azienda gestisce i propri utenti e assegna i ruoli (ADR 0027), ma non definisce ruoli;
- il codice dipende solo da claim OIDC neutri e l'unico accesso a Keycloak è `AmministrazioneIdentita`.

Il prodotto avrà molti ruoli operativi di cantiere (Proprietà, Manager, Amministrativo, Responsabile,
Capocantiere, Caposquadra, Operaio, Subappaltatore) e permessi per modulo e livello (vedere, modificare,
approvare). Alcune regole non sono esprimibili da un ruolo da solo: «il Manager opera solo sui cantieri
che gli sono assegnati» dipende da **dati** (assegnazioni), non da un insieme di permessi.

Limiti dello stato attuale, emersi dal codice e dall'ADR 0025:

1. Il cambio di ruolo si applica al rinnovo del token; per forzarlo si chiudono le sessioni (effetto collaterale
   su utenti che non c'entrano).
2. Il service account di Keycloak ha `map-role`/`map-role-composite` e i permessi v2 sul client dei ruoli: più
   potere di quanto serva a un'applicazione che dovrebbe solo gestire utenti.
3. Il permesso esiste in tre posti da tenere allineati a mano (enum `Permesso`, ruoli-permesso nel realm,
   etichette del frontend; `RealmPermessiTest` ne copre due).
4. Nessuna storia delle modifiche oltre a `platform_audit`; nessun modo di testare ruoli e permessi senza Keycloak.
5. Il vincolo «almeno un amministratore attivo» (ADR 0027) è un lock in memoria: regge su una sola istanza.
6. Non c'è alcun modello di ruolo standard da dare a un'azienda nuova: ogni ruolo non base va costruito a mano.

## Domanda

Dove e come si definiscono ruoli e permessi, in modo che la console di piattaforma e, dove opportuno,
l'amministratore dell'azienda li configurino senza modifiche al software, senza perdere sicurezza,
testabilità e sostituibilità del provider di identità?

## Opzioni

- **A — Stato attuale (ADR 0025).** Ruoli base nel codice, ruoli personalizzati come compositi Keycloak.
- **B — Catalogo nel codice, ruoli nel database per azienda.** Keycloak resta solo identità; tabelle con
  `tenant_id` e RLS per ruoli, permessi dei ruoli e assegnazioni; il backend calcola i permessi effettivi con
  una cache breve e invalidazione.
- **C — B più modelli di ruolo standard** versionati nel codice, copiati in ogni azienda nuova
  (copy-on-create); la personalizzazione per azienda è l'eccezione e si traccia.

L'**ambito sui dati** (assegnazioni utente → cantiere) è un livello distinto dai ruoli e si valuta a parte
(sezione «Ambito sui dati»): vale in qualunque delle tre opzioni.

### Confronto

Legenda: ✅ buono · 🟨 accettabile / con riserve · ❌ debole. Le stime di latenza e costo sono **ragionate, non misurate**.

| Opzione | Dinamicità senza deploy | Sicurezza e isolamento | Sostituibilità Keycloak | Token e latenza | Testabilità | Audit e storico | Effetto di un aggiornamento sui tenant esistenti | Migrazione dai ruoli esistenti | Costo di implementazione | Rischio di blocco |
|---|---|---|---|---|---|---|---|---|---|---|
| **A** | 🟨 solo ruoli *aggiunti* (console); i ruoli base e i nuovi permessi richiedono deploy e realm | 🟨 confine = prefisso del nome imposto dall'adattatore; service account con `map-role` | ❌ ruoli e permessi vivono nel provider; i claim `roles` sono già specifici della forma dei compositi | 🟨 token cresce col numero di permessi; nessuna query | ❌ servono Keycloak e realm per provare i permessi | ❌ solo `platform_audit` (nome e permessi), nessuna storia per ruolo | ❌ un `Permesso` nuovo va a mano in realm, enum, frontend; i ruoli personalizzati non lo ricevono mai | ✅ nessuna (è lo stato attuale) | ✅ nessuno (già fatto) | 🟨 `admin` base protetto, vincolo in memoria; ruoli custom cancellabili solo se non assegnati |
| **B** | ✅ tutto configurabile da dati | ✅ RLS sulle tabelle; nessun potere in più sul provider (anzi, se ne toglie) | ✅ il provider dà solo `sub` e `tenant_id` | ✅ token piccolo; una lettura cache-ata per utente (~sub-ms in cache, 1–3 ms alla ricarica, da misurare) | ✅ test con solo database e `JwtDiTest` | ✅ tabella di audit append-only con differenze | 🟨 un permesso nuovo non è in nessun ruolo finché qualcuno non lo concede, per ogni azienda | 🟨 serve un backfill dei compositi esistenti e una fase a doppia lettura | 🟨 medio: 4 tabelle, servizio, cache, API, UI | ✅ ruoli di sistema calcolati, vincolo transazionale sul database |
| **C** | ✅ come B | ✅ come B | ✅ come B | ✅ come B | ✅ come B; i modelli sono dati di codice, quindi testabili | ✅ come B, con origine (modello/versione) e flag «personalizzato» | ✅ i ruoli non personalizzati seguono il modello in automatico; quelli personalizzati ricevono una proposta con la differenza, mai una modifica silenziosa | 🟨 come B; i ruoli base diventano il primo modello | 🟨 medio-alto: B più riconciliatore e vista delle differenze | ✅ come B |

## Decisione (raccomandazione)

**Raccomando C, costruita su B**, con l'ambito sui dati come livello separato e rinviato al primo modulo che ne
ha bisogno (i cantieri). In sintesi:

1. **Il catalogo dei permessi resta nel codice** e si registra da solo.
2. **Ruoli, permessi dei ruoli e assegnazioni utente → ruolo stanno nel database**, per azienda, con RLS.
3. **Keycloak resta solo identità**: autentica e fornisce `sub`, `tenant_id`, `aud`. Il claim `roles` non è più
   fonte di autorizzazione (resta in lettura solo durante la migrazione).
4. **I ruoli standard sono modelli versionati nel codice**, copiati nell'azienda alla creazione.
5. **Il piano dell'azienda prevale** come oggi: è una verifica separata, non incorporata nei permessi.

Perché C e non B pura: senza modelli ogni azienda parte vuota e ogni nuovo modulo richiede di aggiornare a
mano tutte le aziende. Perché non A: non risolve i punti 3, 4, 5 e 6 del contesto e lega l'autorizzazione al
provider, contro la regola della sostituibilità.

### 1. Catalogo dei permessi nel codice, autoregistrante

- Un permesso è una definizione di codice: `codice` (invariato, es. `attachments:write`, forma
  `<modulo>:<azione>`), `modulo`, `livello` (`VIEW`, `EDIT`, `APPROVE`, `MANAGE`), etichetta e, se serve,
  la funzionalità di piano che lo accompagna. I codici dei permessi esistenti non cambiano (compatibilità con i
  client installati).
- **Autoregistrazione**: `accesso/` definisce un contratto (`ContributoCatalogo`, nome indicativo) e raccoglie
  tutti i bean che lo implementano; ogni modulo pubblica i propri permessi in un bean nel proprio pacchetto.
  Le dipendenze restano verso il basso (il modulo conosce `accesso/`, non viceversa) e un modulo nuovo aggiunge
  i suoi permessi **senza toccare** `accesso/` né i ruoli esistenti. L'enum `Permesso` attuale diventa il
  contributo del nucleo (assistente, notifiche, utenti, allegati, voci di menu).
- **Livelli**: i permessi restano piatti (nessuna gerarchia calcolata in lettura). Il catalogo può indicare
  che `EDIT` *implica* `VIEW`: l'editor dei ruoli li abilita insieme e **salva entrambi** esplicitamente, così il
  risultato è leggibile e verificabile in audit.
- **Coerenza verificata da test** (`CatalogoPermessiTest`): ogni `hasAuthority('x')` nei controller deve
  corrispondere a un permesso del catalogo; un permesso senza endpoint è segnalato. Un endpoint con un codice
  non catalogato fa fallire la CI, non il runtime. Questo sostituisce `RealmPermessiTest` e l'allineamento
  manuale col realm.
- Le etichette: il catalogo è esposto da `GET /api/permissions/catalog` (modulo, livello, etichetta italiana),
  così il frontend non duplica `PERMISSION_LABELS` (da confermare, vedi punti aperti).

### 2. Schema logico delle tabelle

Nomi di tabelle e colonne in inglese (contratto con i client e coerenza con `tenants`, `licenses`, `app_users`).
Tutte seguono la ricetta del repository: `tenant_id NOT NULL` con FK a `tenants ON DELETE CASCADE` e
`CALL enable_tenant_rls(...)`. Niente `add_sync_columns`: non sono dati sincronizzati offline.

**`tenant_roles`** — un ruolo dell'azienda

| Colonna | Note |
|---|---|
| `id` UUID PK | |
| `tenant_id` UUID NOT NULL | RLS |
| `code` TEXT NOT NULL | `[a-z0-9-]{2,40}`, immutabile; `admin`, `operator`, `viewer` restano con questi codici |
| `label` TEXT NOT NULL | etichetta mostrata (max 60) |
| `kind` TEXT NOT NULL | `system` \| `standard` \| `custom` (CHECK) |
| `template_code`, `template_version` | per `standard`: modello e versione da cui deriva |
| `customized` BOOLEAN NOT NULL DEFAULT false | vero dopo una modifica manuale di un ruolo standard |
| `data_scope` TEXT NOT NULL DEFAULT `'all'` | `all` \| `assigned` (CHECK): vedi «Ambito sui dati» |
| `version` BIGINT NOT NULL DEFAULT 0 | blocco ottimistico e chiave di cache |
| `created_at`, `updated_at`, `created_by`, `updated_by` | `*_by` = `sub`, mai nome o email |

Indici: `UNIQUE (tenant_id, code)`; `UNIQUE (tenant_id, id)` (serve alle FK composte); `(tenant_id, kind)`.

**`tenant_role_permissions`** — permessi concessi da un ruolo non di sistema

| Colonna | Note |
|---|---|
| `tenant_id` UUID NOT NULL | RLS, ripetuto per coerenza della policy |
| `role_id` UUID NOT NULL | FK composta `(tenant_id, role_id) → tenant_roles (tenant_id, id) ON DELETE CASCADE` |
| `permission_code` TEXT NOT NULL | **nessuna FK**: il catalogo è nel codice; un codice sconosciuto in lettura è ignorato e segnalato |

PK `(role_id, permission_code)`. Un ruolo `system` non ha righe: i suoi permessi sono **calcolati** (tutto il catalogo),
quindi non possono restare indietro quando il catalogo cresce.

**`user_roles`** — assegnazione utente → ruolo

| Colonna | Note |
|---|---|
| `tenant_id` UUID NOT NULL | RLS |
| `user_id` TEXT NOT NULL | `sub` OIDC; nessuna FK (l'utente vive nel provider) |
| `role_id` UUID NOT NULL | FK composta come sopra, `ON DELETE RESTRICT`: un ruolo assegnato non si cancella |
| `assigned_at` TIMESTAMPTZ, `assigned_by` TEXT | `sub` di chi assegna |

PK `(tenant_id, user_id, role_id)`; indice `(tenant_id, role_id)` per «ruolo in uso» e per contare i titolari di un ruolo
di sistema. Un utente può avere più ruoli: i permessi sono l'**unione**. La regola attuale «al più un ruolo d'account
e uno di sito» (ADR 0027) esiste solo perché i ruoli erano fissi: propongo di abolirla (punto aperto).

**`audit_ruoli`** — storico delle modifiche (append-only)

| Colonna | Note |
|---|---|
| `id`, `tenant_id`, `at` | RLS |
| `actor` TEXT | `sub` di chi agisce, oppure `system` per il riconciliatore |
| `source` TEXT | `tenant_admin` \| `platform_admin` \| `system` |
| `action` TEXT | `role.create`, `role.update`, `role.delete`, `role.assign`, `role.unassign`, `template.upgrade`, `template.flagged`, `bootstrap` |
| `role_code`, `target_user` | `target_user` = `sub`, solo per assegnazioni |
| `details` JSONB | `{added:[codici], removed:[codici], templateVersion:n}`: **mai** nomi, email, password, IP |

Per il tenant sono permessi solo `SELECT` e `INSERT` (nessuna policy per `UPDATE`/`DELETE`). Le assegnazioni utente → ruolo
scrivono anche in `audit_utenti` (ADR 0027), che resta il registro delle operazioni sugli utenti.

**RLS e processi di sistema.** Le quattro tabelle usano la policy standard per tenant. Servono due eccezioni, da
confermare perché toccano la regola di ADR 0010 («mai dati delle aziende nella console»): ruoli e assegnazioni
sono metadati di accesso, non dati di dominio.

- `ContestoWorker` `platform-admin`: policy dedicata su `tenant_roles`, `tenant_role_permissions`, `user_roles`
  per la console (creare l'azienda con i suoi ruoli, rimedio di emergenza, vedi «Rischio di blocco»). Nessun accesso
  a dati di dominio.
- `ContestoWorker` dedicato al riconciliatore dei modelli: policy solo di `INSERT`/`UPDATE` su `tenant_roles` e
  `tenant_role_permissions` e `INSERT` su `audit_ruoli`; **nessun** accesso a `user_roles`. Nessun superuser,
  nessuna RLS disattivata.

### 3. Calcolo dei permessi effettivi

Un solo servizio, `PermessiEffettiviService` (modulo `accesso/`):

1. Il JWT è validato come oggi; dal token si usano solo `sub` e `tenant_id`.
2. `ContestoTenant` fissa l'azienda; la RLS vale per tutte le query seguenti.
3. Chiave di cache `(tenant_id, sub)`. In caso di **miss**, una sola query: i ruoli dell'utente (`user_roles` ⋈
   `tenant_roles`) con i loro permessi (`tenant_role_permissions`).
4. Se tra i ruoli c'è uno `system`: tutto il catalogo. Altrimenti l'unione dei permessi dei ruoli.
5. I codici non presenti nel catalogo si scartano (e si contano in una metrica). Il risultato è un insieme di codici.
6. `RuoloAutoritaConverter` produce `SimpleGrantedAuthority` per ogni codice, come oggi: **`@PreAuthorize("hasAuthority('…')")`
   non cambia**. Il convertitore diventa un componente che usa il servizio.
7. **Il piano prevale** come oggi: i permessi dei ruoli non lo incorporano; i controller continuano a verificare
   `AbilitazioniService` a parte. `/api/me` restituisce i permessi effettivi e la UI incrocia con il piano.
   Feature flag tecniche ed entitlement commerciali restano concetti distinti dai permessi.
8. **Fail-closed**: se la lettura fallisce l'utente non ha permessi (503 o 403), mai quelli di una cache scaduta
   oltre il TTL.

Effetto sul token: non porta più permessi, quindi non cresce con il catalogo. Un solo accesso al database per utente
per TTL, non per richiesta. Dove ci sono più istanze la cache è per istanza.

### 4. Cache e invalidazione

- Cache locale (es. Caffeine) per `(tenant_id, sub)` con **TTL massimo 60 s** e dimensione limitata.
- Ogni scrittura (modifica ruolo, assegnazione, riconciliazione) avviene in transazione, incrementa `tenant_roles.version`
  e, **dopo il commit**, espelle le voci interessate: tutta l'azienda se cambia la definizione di un ruolo, il solo
  utente se cambia un'assegnazione. Sulla stessa istanza l'effetto è immediato.
- Con più istanze, l'espulsione non si propaga da sola: il limite resta il TTL (≤ 60 s, comunque meglio del rinnovo
  del token dell'ADR 0025). Se servirà, si propaga con `LISTEN/NOTIFY` di PostgreSQL su un canale per azienda: non
  è necessario oggi (un solo server) e si aggiunge senza cambiare il modello.
- La revoca di accesso (disattivazione dell'utente) resta del provider (sessioni chiuse, ADR 0027); non dipende da questa cache.

### 5. Modelli di ruolo standard

- I modelli sono **dati nel codice** (`ModelloRuolo`: `codice`, `versione`, etichetta, insieme di permessi, `data_scope`
  predefinito), non una tabella: si rivedono in pull request, si testano e escono con la release. Le costanti
  attuali di `Ruolo` diventano i primi modelli (`admin` → ruolo di sistema; `operator`, `viewer` → standard).
  I nuovi ruoli operativi (Manager, Amministrativo, Responsabile, Capocantiere, Caposquadra, Operaio,
  Subappaltatore) sono modelli da definire con il proprietario del prodotto, modulo per modulo.
- **Copy-on-create**: alla creazione dell'azienda si copiano i modelli in `tenant_roles` (`kind='standard'`,
  `template_version` = versione corrente, `customized=false`) più il ruolo di sistema.
- **Personalizzazione**: modificare un ruolo standard lo marca `customized=true` (la versione di partenza resta
  registrata). Il ruolo `custom` è senza modello. Si tracciano entrambi in `audit_ruoli`.
- **Aggiornamento di un modello** (nuova versione con permessi aggiunti o tolti) — politica **prudente, fail-closed**:
  - un riconciliatore, all'avvio e su richiesta della console, applica la nuova versione ai ruoli standard **non
    personalizzati** (audit `template.upgrade`, origine `system`);
  - un ruolo **personalizzato** non viene mai modificato in silenzio: si registra `template.flagged` e l'amministratore
    vede la differenza e decide (applica, ignora);
  - un modello **nuovo** (nuovo ruolo) viene aggiunto a tutte le aziende esistenti, perché è puramente additivo e
    non assegnato a nessuno;
  - un permesso nuovo di catalogo **non** entra mai da solo in un ruolo `custom` o personalizzato;
  - un permesso rimosso dal catalogo si ignora in lettura e si elimina dal riconciliatore.
- I ruoli standard **non si cancellano** (si possono personalizzare), così il riconciliatore non deve ricordare cosa è
  stato tolto; i ruoli `custom` si cancellano solo se non assegnati.

### 6. Ruoli di sistema e rischio di blocco

- Il ruolo di sistema (oggi `admin`, in italiano «Proprietà»/«Amministratore»: la corrispondenza è un punto aperto)
  **non si modifica né si cancella**; i suoi permessi sono l'intero catalogo, calcolati.
- **Almeno un titolare attivo** del ruolo di sistema: ogni operazione che lo toglierebbe all'ultimo è rifiutata (409).
  Il controllo avviene **nella stessa transazione** con un blocco di riga sull'azienda (`SELECT … FOR UPDATE`), che
  elimina il limite «una sola istanza» dell'ADR 0027. Che il titolare sia «attivo» lo sa solo il provider: vedi punti aperti.
- Chi non è titolare del ruolo di sistema non può assegnarlo né modificarne i titolari, salvo avere `roles:manage` esplicito:
  il permesso di gestire i ruoli è distinto da quello di gestire gli utenti e si concede con prudenza.
- Poiché esiste sempre un titolare del ruolo di sistema, nessuna modifica a un ruolo personalizzato può lasciare
  l'azienda senza nessuno che amministri.
- **Rimedio di emergenza**: la console di piattaforma (con la policy dedicata) può assegnare il ruolo di sistema a
  un utente di un'azienda, con audit `source='platform_admin'`. Resta l'accesso a Keycloak solo per l'identità.

### 7. Ambito sui dati (livello separato)

**Sì, serve**, e non va nei ruoli. Il ruolo dice *che cosa* si può fare (`site:approve`), l'ambito dice *dove*
(quali cantieri). Mescolarli moltiplicherebbe i ruoli («Manager Cantiere A», «Manager Cantiere B»).

- **Attributo del ruolo**: `tenant_roles.data_scope` = `all` (opera su tutta l'azienda) o `assigned` (solo sulle risorse
  assegnate). Il catalogo indica per ogni permesso se ha senso un ambito (`ambitoApplicabile`).
- **Assegnazioni nel dominio**: la tabella (es. `assegnazioni_cantiere`: `tenant_id`, `user_id`, `cantiere_id` con FK al cantiere)
  appartiene al **modulo del dominio** che possiede l'entità, perché solo lì si può avere una FK vera. `accesso/` definisce
  il contratto `AmbitoDati` (livello sicurezza) e il dominio lo implementa con un bean raccolto come i contributi del catalogo.
- **Applicazione**: il servizio del dominio chiede `AmbitoDati.risorseVisibili(utente, tipo)` e riceve «tutte» o un
  insieme di id; il filtro entra nella query del repository, accanto a `tenant_id` e `deleted_at IS NULL`.
  Difesa in profondità con RLS su un secondo parametro di sessione è possibile, ma **non** la raccomando ora (costo
  e rischio di errori alto, beneficio piccolo a fronte del filtro nel servizio e dei test di isolamento).
- **Tempi**: non si implementa finché non esiste il modulo cantieri (voce 2.9 della roadmap, in attesa del dominio).
  Lo schema sopra riserva già `data_scope`, quindi non servirà una migrazione dei ruoli.
- La permissione sul ruolo (`data_scope` per ruolo) è la scelta più semplice; la variante «ambito per modulo
  dentro il ruolo» è più espressiva e si valuta quando il primo caso reale la richiede (punto aperto).

### 8. Piano di migrazione dai ruoli compositi dell'ADR 0025

Strategia **additiva e reversibile**, senza interrompere gli utenti, in passi rilasciabili separatamente:

1. **Predisposizione** (nessun effetto): catalogo autoregistrante, tabelle, RLS, modelli, creazione azienda con i modelli.
   Per le aziende esistenti: ruolo di sistema, `operator`, `viewer` standard. Nessuna lettura ancora.
2. **Backfill** (job da console, idempotente, con anteprima): per ogni azienda legge da `AmministrazioneIdentita`
   (`listRoles`, `listUsers`) i ruoli personalizzati (`<slug>.<nome>` → `tenant_roles` `custom`, con il loro insieme di
   permessi) e le assegnazioni degli utenti (→ `user_roles`; `admin`→ruolo di sistema, `operator`, `viewer`,
   compositi). Rapporto finale con i codici sconosciuti o in conflitto; nessun dato in Keycloak viene modificato.
3. **Doppia lettura**: `PermessiEffettiviService` calcola dal database **e** dal claim `roles`; la sorgente è una
   proprietà (`ibrido` → `db`). In `ibrido` il token continua a concedere e una metrica conta le differenze
   (permessi presenti in un solo posto). Si resta finché le differenze sono zero.
4. **Passaggio**: la sorgente diventa `db`. Le scritture di `/api/users` (ADR 0027) e della console sui ruoli vanno solo al
   database; `AmministrazioneIdentita` non crea più ruoli. Il ritorno indietro è cambiare la proprietà: Keycloak è
   ancora intatto.
5. **Pulizia** (rilascio successivo, modifiche al realm): si tolgono i compositi e il client `civil-beefy-ruoli`, i
   ruoli-permesso del realm, `adminPermissionsEnabled` e i permessi v2 del service account (che perde `map-role`),
   `RealmPermessiTest` e i metodi sui ruoli di `AmministrazioneIdentita`. Il realm si modifica dal file JSON versionato
   e, per le installazioni esistenti, da `keycloak-setup`.

Compatibilità con i client installati: `/api/me` mantiene il formato (elenco di permessi). Se i client leggessero
`roles` dal token è da verificare prima del passo 4.

### 9. Funzioni dell'amministratore dell'azienda

- La console di piattaforma crea e modifica i ruoli di qualunque azienda (come oggi).
- L'amministratore dell'azienda gestisce **ruoli e assegnazioni della propria azienda** con il nuovo permesso
  `roles:manage` (distinto da `users:manage`), assegnato per impostazione solo al ruolo di sistema. Non può
  concedere un permesso che il piano dell'azienda esclude (non ha effetto, e l'editor lo nasconde).
- Un amministratore non può creare un ruolo con più permessi di quanti ne abbia lui stesso: nessuna escalation
  (regola da confermare, vedi punti aperti).

## Alternative scartate

- **A — mantenere l'ADR 0025.** Funziona e non richiede migrazione, ma lascia il permesso in tre posti, lega
  l'autorizzazione al provider, non dà storia né test senza Keycloak, e il vincolo «almeno un amministratore» regge
  solo su una istanza. È la scelta più economica nel breve; la scarto perché il costo cresce con ogni ruolo e modulo.
- **B pura (senza modelli).** Ogni azienda parte vuota e ogni modulo nuovo richiede un intervento per azienda.
- **Permessi in attributi o ruoli Keycloak, con policy engine esterno** (Authorization Services, OPA, Casbin): aggiungono
  dipendenze o legano il modello al provider, contro la regola dei claim neutri.
- **Deroghe per utente** (permessi concessi o negati a un singolo utente fuori dai ruoli): creano una rete di eccezioni
  non verificabile. Si risolvono con un ruolo dedicato.
- **Modelli in tabella** (editabili dalla console): sposterebbero la politica in un posto senza revisione né test; i
  modelli cambiano di rado e con una release.
- **Ambito dentro il ruolo come permesso composto** (`site:approve:cantiere-a`): esplode il catalogo e confonde azione e dati.
- **Permessi del ruolo nel token**: già scartato nell'ADR 0025 per dimensione e invalidazione; qui ha lo stesso difetto.

## Conseguenze

Positive
- Un solo posto per definire ruoli e permessi, con storia (`audit_ruoli`) e test senza Keycloak.
- Cambio di un ruolo effettivo in ≤ 60 s senza chiudere sessioni; immediato sulla stessa istanza.
- Keycloak sostituibile: restano `sub`, `tenant_id`, `aud`; il service account perde `map-role`.
- Un modulo nuovo si aggiunge dichiarando i permessi; i ruoli di sistema li ricevono da soli, i modelli con una versione.
- Il vincolo «almeno un amministratore» diventa transazionale.

Costi e rischi
- Una lettura in più per utente ogni ≤ 60 s (cache) e un componente da far funzionare bene con più istanze.
- Quattro tabelle con RLS nuove e due eccezioni di policy da documentare e verificare: la PR che le introduce passa
  da `/security-review` e da una revisione completa.
- La migrazione richiede una fase a doppia lettura e una verifica sulle aziende reali.
- Durante la doppia lettura l'unione con il claim può mantenere vivo un permesso già revocato nel database fino alla
  scadenza del token: è accettato per quella fase, e finisce con il passaggio a `db`.
- Gli ADR 0025 (in parte) e 0027 (assegnazione dei ruoli) cambiano; `docs/gestione-utenti-e-aziende.md` si aggiorna
  nelle PR di implementazione, non in questa.

## Rischi e punti aperti

Non ho potuto verificare (letti solo i file indicati nel task, nessun altro):

1. **Quando e dove si fissa `ContestoTenant`** rispetto alla conversione del JWT in autorità: la RLS richiede il contesto
   prima della query. Potrebbe servire spostare il calcolo in un filtro dopo `ContestoTenant`, o una transazione dedicata
   con il parametro di sessione impostato. Da leggere prima della voce 2.3.
2. **`AbilitazioniService`, `Funzionalita`, `ContestoWorker`, `app_users`**: non letti. Il disegno assume che il piano resti
   una verifica separata e che esista un meccanismo di worker con policy dedicata. La struttura di `app_users` (rubrica)
   potrebbe già dare lo stato attivo dell'utente.
3. **«Titolare attivo»**: lo stato attivo/disattivo è oggi nel provider (ADR 0027). Opzioni: copiarlo in `app_users` o
   interrogare il provider durante la transazione. Da decidere e provare.
4. **Disallineamenti nel repository** (non risolti qui): l'ADR 0027 cita la migrazione `V22` per `audit_utenti`, ma in
   `db/migration` il massimo è `V6`; esistono due ADR con il numero `0028`; le voci 5.4 e 5.15 citate negli ADR
   0025 e 0027 non sono più in `docs/roadmap.md`. Il numero Flyway da usare è quello segnalato dall'hook al momento
   dell'implementazione (ADR 0013).
5. **Client installati**: non so se leggono `roles` dal token o solo `/api/me`. Decide quanto è sicuro il passo 4.
6. **Prestazioni**: latenza e dimensione della cache sono stime; vanno misurate con dati realistici prima del passo 3.
7. **Dati personali nell'audit**: `sub` è un identificativo pseudonimo; nelle richieste di cancellazione GDPR potrebbe
   servire anonimizzarlo. Da confrontare con `docs/privacy-gdpr.md`.
8. **Più istanze**: la cache non è condivisa. Va bene con il server unico; con più istanze valutare `LISTEN/NOTIFY`.

Da decidere (responsabile del prodotto):

- **D1 (deciso: database).** Assegnazioni utente → ruolo nel database (raccomandato) o ruoli *semplici* (senza permessi) mantenuti in Keycloak
  come solo nome. La seconda mantiene un'operazione sul provider per ogni ruolo e il doppio posto, ma riduce la
  migrazione degli utenti.
- **D2 (deciso: abolito).** Abolire il limite «un ruolo d'account e uno di sito» (raccomandato: i permessi sono l'unione).
- **D3 (deciso in parte).** Il ruolo di sistema coincide con «Proprietà» o c'è anche un «Amministratore» con meno potere? E quali sono i
  permessi dei nuovi ruoli operativi (contenuto dei modelli)?
- **D4 (deciso: sì, con `roles:manage` e senza escalation).** Può l'amministratore dell'azienda creare ruoli (raccomandato, con `roles:manage` e senza escalation) o solo
  assegnare quelli esistenti?
- **D5 (deciso: ambito per ruolo, `data_scope`).** Ambito dei dati per ruolo (semplice) o per modulo dentro il ruolo.
- **D6 (deciso: confermate).** Le due eccezioni di policy (console di piattaforma, riconciliatore): confermare che ruoli e assegnazioni sono
  metadati di accesso e non dati di dominio.
- **D7 (deciso: dal backend).** Etichette dei permessi: dal backend (raccomandato) o ancora nel frontend.

Nota su D3: il ruolo di sistema ha il codice `admin` (invariato) e l'etichetta «Proprietà»; non esiste un «Amministratore»
distinto con meno potere. I permessi dei nuovi ruoli operativi **non** sono decisi: si definiscono modulo per modulo,
con il proprietario del prodotto, nelle voci che introducono i permessi (i modelli crescono con i moduli).

## Esito della voce 2.5 (API di ruoli e assegnazioni lato azienda)

Decisioni prese implementando `GestioneRuoliController` / `GestioneRuoliService` (`/api/roles`):

- **`roles:manage` è un permesso vero** (non più «solo interfaccia»), per impostazione **solo del ruolo di sistema**. Il
  modello **Manager** non lo ha più: nuova **versione 2** del modello (la v1 era una bozza). Le aziende esistenti con
  il Manager v1 lo aggiornano con il riconciliatore (voce 2.8) se il ruolo non è personalizzato. **Regola esplicita**:
  chi ha `roles:manage` ma non è titolare del ruolo di sistema può gestire ruoli e assegnazioni ma **non può assegnare
  né togliere il ruolo di sistema** (403). Questo precisa la sezione 6, che lasciava intendere che `roles:manage`
  bastasse a modificarne i titolari: un permesso concedibile a un ruolo personalizzato non deve poter creare nuovi
  proprietari.
- **Titolare = assegnazione nel database**, senza guardare lo stato «attivo» nel provider (punto aperto 3). È la scelta
  più semplice e non fa dipendere una transazione dal provider; il rischio è che un titolare disattivato conti ancora:
  se è l'ultimo, l'azienda ha un proprietario che non può entrare, e il rimedio è il rimedio di emergenza della console
  (voce 2.6). Copiare lo stato in `app_users` o interrogare il provider nella transazione resta aperto.
- **Blocco di riga sull'azienda** (`SELECT id FROM tenants WHERE id = ? FOR UPDATE`) all'inizio di ogni scrittura: le
  scritture della stessa azienda si serializzano anche tra istanze, quindi due titolari non possono togliersi a vicenda
  il ruolo di sistema (test di concorrenza in `GestioneRuoliApiTest`).
- **Nessuna escalation, in dettaglio**: creando un ruolo, o aggiungendo permessi a uno esistente, ogni permesso
  aggiunto (compresi quelli implicati) deve essere posseduto da chi agisce — il titolare del ruolo di sistema ha tutto
  il catalogo, gli altri le autorità con cui hanno superato `@PreAuthorize`; assegnando un ruolo, tutti i suoi permessi
  devono essere posseduti da chi assegna. Toglierli è sempre ammesso. I permessi che un ruolo ha già non si ricontrollano.
- **Piano**: un permesso con `DefinizionePermesso.funzionalita` non incluso nel piano (oggi `assistant:use` richiede
  `aiAssistant`) non si può aggiungere a un ruolo (400); assegnare un ruolo che lo contiene già resta ammesso (non ha
  effetto).
- **Audit**: `audit_ruoli.source = 'tenant_admin'` è una costante del servizio, mai letta dalla richiesta; `actor` è il
  `sub` del JWT; i dettagli hanno solo codici (`added`, `removed`, flag). Le assegnazioni scrivono anche `user.role` in
  `audit_utenti`. `tenant_roles.version` sale a ogni modifica della **definizione** (non a ogni assegnazione, per non
  invalidare un modulo di modifica aperto); la cache si espelle dopo il commit (azienda intera per un ruolo, il solo
  utente per un'assegnazione).
- **Utente destinatario**: assegnando un ruolo, l'utente deve esistere nell'azienda (porta `VerificaUtentiAzienda`,
  definita in `accesso/` e implementata in `identita/` con `listUsers`; la chiamata al provider avviene prima della
  transazione, non sotto il blocco). Si evita così che un identificativo inventato conti come «titolare» e aggiri
  l'ultimo titolare. Togliere un ruolo non richiede che l'utente esista (si possono ripulire assegnazioni orfane). I
  codici del ruolo di sistema e dei modelli standard sono riservati: un ruolo personalizzato non può usarli.
- **Ambito sui dati (`dataScope`)**: non fa parte della regola «nessuna escalation» (non è ancora applicato ai dati,
  voce 2.9). Quando lo sarà, allargarlo da `assigned` a `all` andrà trattato come una concessione.
- **Backfill (2.4)**: dopo la prima scrittura dell'azienda (una riga di `audit_ruoli` con origine `tenant_admin`) il
  backfill non riallinea più i ruoli esistenti, non rimette le assegnazioni tolte e non ricrea i ruoli eliminati
  dall'azienda; aggiunge solo i ruoli nuovi con le loro assegnazioni (`RapportoBackfill.limitatoAiNuovi`). Prima della
  prima scrittura si comporta come prima. Un blocco totale è più semplice ma impedirebbe di importare i ruoli creati
  nel provider dopo la prima modifica; per questo si è scelta la limitazione.
- **Ibrido**: finché le assegnazioni non sono nel database (backfill) nessuno è titolare per il database, quindi
  nessuno può assegnare o togliere il ruolo di sistema con queste API; i permessi per l'escalation di chi non è titolare
  vengono dal token. Il backfill è il passo che precede l'uso reale.
- **Backfill automatico (2.9c)**: `BackfillRuoliAvvio` esegue il backfill per tutte le aziende a ogni avvio dell'API, in un thread
  a parte con ritentativi se il provider non risponde. Resta sicuro perché il backfill è additivo e si limita ai ruoli
  nuovi dopo la prima scrittura dell'azienda o della console (sopra). Alternative scartate: Spring Batch (eccessivo per
  un'operazione idempotente per azienda) e la sincronizzazione verso il provider a ogni modifica di un ruolo (con la
  sorgente `db` le modifiche valgono subito, la cache si svuota al commit).

## Esito della voce 2.6 (console di piattaforma sul database)

- **Stesso servizio, contesto diverso.** `GestioneRuoliService` espone `Piattaforma` (azienda e amministratore
  espliciti, worker `platform-admin`): le regole della 2.5 non sono duplicate. Differenze volute: origine
  `platform_admin` fissa in `audit_ruoli` (`actor` = `sub` dell'amministratore); nessuna regola di escalation (la
  console è l'operatore del prodotto) e il ruolo di sistema può assegnarlo e toglierlo anche chi non ne è titolare;
  restano l'ultimo titolare (409), il piano dell'azienda (licenza dell'azienda indicata), i codici riservati, il
  ruolo di sistema non modificabile e il `DELETE` idempotente. Ogni modifica scrive anche in `platform_audit`, nella
  stessa transazione, senza dati personali; la cache si espelle dopo il commit.
- **Rimedio di emergenza** (sezione 6): `POST /api/platform/tenants/{id}/users/{userId}/emergency-owner` con
  `{"confirm":true}` (senza conferma 400). L'utente deve esistere nell'azienda (404 altrimenti). Solo aggiunge, quindi
  non può togliere l'ultimo titolare; audit `role.assign` con `details.emergency = true` e `role.emergency-owner` in
  `platform_audit`; idempotente (`assigned: false` se lo era già).
- **Transizione (punto 4 dell'incarico): solo database, nessuna scrittura sul provider.** Scelta per non togliere
  accessi in produzione: finché la sorgente è `ibrido` il token concede ancora, e scrivere anche i compositi
  significherebbe modificare permessi e chiudere sessioni in produzione, con un fallimento a metà tra due sistemi;
  il database da solo può solo *aggiungere* accessi. Conseguenze: (1) un ruolo tolto o ristretto dalla console non
  revoca ciò che il token già porta (per bloccare subito si disattiva l'utente, che resta sul provider); (2) le
  differenze con il token crescono e compaiono in `civilbeefy.permessi.differenze`: sono attese, e il criterio
  «differenze zero» prima del passaggio a `db` (voce 2.9) va verificato dopo un ultimo backfill; (3) un ruolo creato
  dalla console non è visibile in `/api/users` (ancora sul provider) fino alla voce 2.7. `updateUser` e `createUser`
  della console mandano al provider solo i ruoli base e conservano i compositi che l'utente ha già: non si tolgono
  accessi per effetto collaterale.
- **Backfill**: le scritture della console (origine `platform_admin`, escluse le righe `bootstrap` del backfill
  stesso) limitano il backfill ai ruoli nuovi, come le scritture dell'azienda.

## Esito della voce 2.7 (pagina dei ruoli e utenti sul database)

- **`/api/users` sul database.** Elenco, invito e modifica dei ruoli leggono e scrivono `user_roles` tramite
  `GestioneRuoliService` (`ruoliPerUtente`, `verificaAssegnabili`, `impostaRuoli`): una transazione con blocco di riga,
  nessuna escalation, ultimo titolare, audit `tenant_admin`, cache espulsa dopo il commit. Il campo `roles` degli utenti
  contiene ora i **codici dei ruoli dell'azienda**; `GET /api/users/roles` restituisce `[{code, label, kind}]` (nessun
  permesso né conteggio). Contratto cambiato di proposito (la 2.6 lo aveva annunciato).
- **Il provider riceve un solo ruolo base** (decisione nuova): il più alto tra `admin`, `operator`, `viewer` che
  l'utente ha, altrimenti `viewer` (il minimo, perché il provider vuole sempre un ruolo base valido). Si aggiorna solo se
  cambia; i compositi già presenti restano. Con la sorgente `ibrido` un utente con soli ruoli non base (es. Manager) ha
  quindi nel token i permessi di `viewer` finché la 2.9 non cambia la sorgente: la differenza è attesa e compare nella
  metrica `civilbeefy.permessi.differenze`. La UI lo dichiara senza promettere effetti immediati.
- **Più ruoli per utente.** La regola «al più un ruolo d'account e uno di sito» vale ancora nella console di
  piattaforma (che continua a usare il provider per i ruoli base, 2.6) ma è abolita per `/api/users` e per la pagina
  Utenti. Serve almeno un ruolo, senza doppioni.
- **Invito in due tempi senza utenti a metà** nel caso normale: esistenza dei ruoli e nessuna escalation si verificano
  *prima* di creare l'utente nel provider; la scrittura nel database avviene subito dopo. Se quest'ultima fallisse per una
  gara (ruolo eliminato nel frattempo) l'utente resterebbe nel provider con un ruolo base e senza ruoli nel database:
  è recuperabile cambiandogli i ruoli.
- **Primo amministratore.** `createTenant` assegna il ruolo di sistema a `<sigla>.admin` nel database (stesso ordine
  della 2.6: prima il provider, poi il database, con audit `platform_admin`); se la scrittura fallisce l'azienda e
  l'utente si eliminano.
- **Editor.** Mostra il catalogo da `GET /api/roles/permissions` (include la concedibilità). Non mostra i permessi
  esclusi dal piano, salvo quelli già nel ruolo; disattiva quelli che chi agisce non ha o che implicano un permesso non
  concedibile; i permessi «solo interfaccia» restano visibili con l'etichetta «solo menu» perché i modelli standard li
  usano per il menu. Le implicazioni del catalogo sono applicate nell'editor (salva i permessi già espansi) e dal backend.
- **Etichette dei permessi.** `PERMISSION_LABELS` resta com'è: la console di piattaforma usa un altro realm e non è
  verificato che `GET /api/permissions/catalog` risponda ai suoi token, e le etichette del catalogo (brevi, per
  l'editor) sono diverse da quelle estese del profilo. La rimozione della duplicazione è rimandata.

## Esito della voce 2.8 (riconciliatore dei modelli)

- **Migrazione V8.** Colonne `flagged_template_version` (segnalazione già fatta) e `ignored_template_version` (scelta
  «ignora») su `tenant_roles`; policy `DELETE` per il worker `riconciliatore-ruoli` **solo** su
  `tenant_role_permissions` (nessun DELETE su `tenant_roles`, nessun accesso a `user_roles`); nuove azioni di
  `audit_ruoli`: `template.apply`, `template.ignore`, `catalog.cleanup` (si aggiungono a `template.upgrade` e
  `template.flagged`, già previste).
- **Una sola logica, due ingressi.** `RiconciliatoreModelli.azienda/tutte` è eseguito all'avvio e dalla console; in
  scrittura riusa `assicuraRuoli` per i modelli nuovi. Anteprima senza scritture né blocchi; in scrittura prende il blocco
  di riga (`FOR UPDATE`) sui ruoli standard dell'azienda. Il worker non può bloccare `tenants`: il blocco di riga sui
  ruoli serializza il job con le modifiche dell'azienda sugli stessi ruoli; una modifica già iniziata prima del job
  prevale (il job aspetta il suo commit).
- **Ruolo non personalizzato**: permessi, ambito ed etichetta della versione corrente, `template_version` e `version`
  aggiornati, audit con soli codici e versioni, cache espulsa **dopo** il commit. **Ruolo personalizzato**: mai
  modificato; la segnalazione si scrive solo se esiste una differenza (permessi o ambito) e una sola volta per versione.
  Senza differenza non si scrive nulla.
- **Scelta dell'amministratore** (`PUT /api/roles/{code}/template-update`, `{action, templateVersion}`): la versione
  deve essere quella corrente del modello (altrimenti 409, decisione su dati vecchi). *Applica*: il ruolo torna al modello
  (`customized=false`, `template_version` = versione), con le regole della 2.5 (nessuna escalation, piano, audit
  `tenant_admin`). *Ignora*: si ricorda la versione e non si tocca il ruolo; non concede nulla. Entrambe idempotenti.
  `GET /api/roles` espone `templateUpdate` (versione, aggiunti, tolti) finché c'è qualcosa da decidere.
- **Pulizia del catalogo.** I codici non più nel catalogo si cancellano da tutte le righe di `tenant_role_permissions`
  (anche dei ruoli personalizzati: la lettura li ignorava già, quindi non cambiano i permessi effettivi e non si espelle la
  cache né si incrementa `version`).
- **Console.** Pulsanti Anteprima/Applica nella scheda Ruoli di ogni azienda (con conferma), per azienda; l'endpoint per
  tutte le aziende esiste ma non ha ancora un pulsante: la vista singola basta finché le aziende sono poche. Ogni
  applicazione che scrive lascia `roles.reconcile` in `platform_audit` con soli codici e conteggi.

## Esito della voce 2.9 (sorgente `db` e contratto `AmbitoDati`)

- **Interruttore, non passaggio.** Esiste la sorgente `SorgentePermessi.DB`, ma il valore predefinito resta `ibrido`:
  la variabile di produzione `SORGENTE_PERMESSI` (`claim` | `ibrido` | `db`) è letta da `application.yml` e passata al
  servizio API da `infra/deploy/cloud/compose.yml`. Il ritorno a `ibrido` è cambiare la variabile e riavviare, senza
  nuova release (Keycloak è ancora intatto, voce 2.10).
- **Con `db`** `RuoloAutoritaConverter` ignora il claim `roles`: le autorità sono i permessi di
  `PermessiEffettiviService` per `(azienda, sub)` (via `PermessiDaDatabase`) più `ROLE_<codice>` per i ruoli
  dell'azienda il cui codice coincide con un ruolo base (`admin`, `operator`, `viewer`; nessun codice del token).
  **Fail-closed**: se la lettura fallisce l'utente resta autenticato ma senza autorità e la richiesta riceve 503 con `Retry-After` da `PermessiNonDisponibiliFilter` (un 403 sarebbe
  trattato come definitivo dalla coda offline dei client); `/api/me` risponde 503 (`PermessiNonDisponibiliException`); la cache non conserva gli errori e non serve voci scadute.
  Metrica `civilbeefy.permessi.letture_fallite`. Token senza azienda valida o senza `sub`: nessun permesso.
  `/api/me` e la rubrica (`app_users.roles`) usano gli stessi ruoli della sorgente; con `db` sono i codici dei ruoli
  dell'azienda (anche personalizzati), non più quelli del token. Il piano (`AbilitazioniService`) continua a prevalere.
- **Controllo all'avvio** (solo con `db`): `ControlloTitolariAvvio` conta le aziende senza alcun titolare del ruolo di
  sistema, WARN con conteggio e id (mai nomi), gauge `civilbeefy.permessi.aziende_senza_titolare`; non blocca l'avvio.
- **`AmbitoDati`** (sezione 7): `AmbitoDati.risorseVisibili(azienda, utente, tipo)` → `AmbitoRisorse` (`Tutte` oppure
  `Insieme` di id); i moduli di dominio pubblicano un bean (`gestisce(tipo)`), raccolto da `AmbitiDati`. Ripiego
  `AmbitoDatiNucleo`: «tutte» se **almeno un** ruolo dell'utente è `all` (unione dei ruoli; il ruolo di sistema lo è sempre), altrimenti
  nessuna (un ruolo `assigned` senza implementazione di dominio non vede nulla: fail-closed; utente senza ruoli
  idem). Nessuna implementazione di dominio né dati: la prima applicazione arriva con il modulo cantieri.
- **Doppia lettura.** `ConfrontoPermessi` resta, ma solo per `ibrido` (con `claim` e `db` non legge nulla);
  `claim` e `ibrido` restano funzionanti e testati perché servono al ritorno indietro.

### Procedura di attivazione (a cura dell'utente)

1. Release e Deploy di questa versione (sorgente ancora `ibrido`).
2. Backfill (voce 2.4) per **tutte** le aziende dalla console.
3. Controllare che `civilbeefy.permessi.differenze` sia a zero (ed eventualmente `civilbeefy.permessi.letture_fallite`).
4. Impostare `SORGENTE_PERMESSI=db` nel `.env` della macchina e riavviare l'API; leggere il log di avvio: nessun WARN
   «aziende senza titolare» (gauge `civilbeefy.permessi.aziende_senza_titolare` a zero).
5. Ritorno indietro: `SORGENTE_PERMESSI=ibrido` (o `claim`) e riavvio.

## Esito della revisione dei ruoli e dei permessi per voce di menu (voce 2.9b)

- **Ruoli dell'azienda**: Proprietà, Manager, Responsabile, Amministrativo, Capocantiere, Caposquadra, Operaio e Subappaltatore /
  Cottimista, più l'Amministratore (il ruolo di sistema, `admin`: il primo utente fornito all'azienda). «Proprietà» è un
  modello nuovo (non coincide più con `admin`): tutte le voci in Modifica, senza `roles:manage`, che resta solo al ruolo
  di sistema (sezione 9).
- **`operator` e `viewer` non sono più ruoli dell'azienda ma restano ruoli base tecnici** (`ModelliRuolo.BASE_TECNICI`):
  la sorgente `ibrido`, il backfill (2.4) e `ruoloBase` degli utenti li usano ancora, e toglierli ora costringerebbe a
  riscrivere la transizione. `GestioneRuoliService.elenca()` (pagina dei ruoli e selettore della pagina Utenti) li nasconde
  se nessun utente li ha. Spariscono del tutto con la pulizia di Keycloak (2.10).
- **Permessi per voce di menu** (`VociMenu`, `PermessiMenu`): ogni voce con pagina ha `<chiave>:view` e `<chiave>:edit`
  (modificare implica vedere), «solo interfaccia» finché il modulo non esiste. Sostituiscono `management:view` e
  `site:*` (tolti da `Permesso`, dal catalogo e dal realm); la pulizia dei ruoli la fa il riconciliatore. Nei modelli i
  permessi sono già chiusi rispetto alle implicazioni (modifica ⊇ vedere), perché il seed dell'azienda li copia così come sono.
- **Sorgenti `claim` e `ibrido`**: i permessi di menu non passano per i ruoli-permesso del realm; `Ruolo.vociDiMenu()`
  li concede ai ruoli base (admin: tutte; operator: lavoro in modifica e consultazione del cantiere).
- **Editor**: una riga per voce, nell'ordine del menu; casella = la vede, scelta Consultazione/Modifica accanto.
- **Versioni dei modelli**: Manager v3; Responsabile, Amministrativo, Capocantiere, Caposquadra, Operaio, Subappaltatore e
  Operatore v2; Proprietà v1. I ruoli non personalizzati si aggiornano da soli all'avvio; quelli personalizzati mostrano la differenza.

## Esito della voce 2.10 (pulizia di Keycloak)

La sorgente dei permessi in produzione era già `db` e il backfill automatico (PR #57) aveva già allineato le aziende.
Con la 2.10 si toglie tutto ciò che serviva alla transizione:

- **Keycloak**: realm senza ruoli di realm (`admin`, `operator`, `viewer`, ruoli-permesso), senza client
  `civil-beefy-ruoli`, senza il mapper `roles` e senza `adminPermissionsEnabled`; `keycloak-setup.sh` non crea più
  ruoli-permesso, client dei ruoli né permessi v2 e il service account non ha più `query-clients`. Gli utenti demo di
  sviluppo hanno id fissi e i ruoli li assegna `PopolatoreTenantDemo`. Nelle installazioni esistenti i vecchi ruoli
  restano, inutilizzati, e si possono eliminare a mano (vedi `infra/keycloak/README.md`).
- **`identita/`**: `AmministrazioneIdentita` gestisce solo utenti, password, invito e attivazione
  (`createUser(tenantId, utente, password)`, `updateUser(tenantId, id, enabled)`, `eliminaAzienda(tenantId)`).
  `UtenteTenant.roles` resta nel JSON dell'API ma lo riempie il chiamante dal database.
- **`accesso/`**: restano solo i permessi dal database. Tolti `SorgentePermessi` (`claim` e `ibrido`, la variabile
  `SORGENTE_PERMESSI`), `ConfrontoPermessi` e le sue metriche `civilbeefy.permessi.differenze`, l'enum `Ruolo`
  (`Ruolo.vociDiMenu()`, `ROLE_*`), `BASE_TECNICI` e i modelli `operator` e `viewer`, `SicurezzaProperties`. Le autorità
  sono i soli permessi letti da `PermessiDaDatabase`: un utente senza ruoli nel database non ha permessi. I ruoli
  standard senza più modello e senza utenti (`operator`, `viewer` delle aziende esistenti) restano nel database ma sono
  nascosti dall'elenco; nessuna migrazione.
- **`piattaforma/`**: tolti `BackfillRuoliService`, `BackfillRuoliAvvio`, `RuoliBackfillController`, il pulsante
  nella console e `RuoliAziendaService.allinea`. La console scrive tutti i ruoli di un utente nel database
  (`Piattaforma.impostaRuoli`); i ruoli personalizzati hanno ancora il nome `<sigla>.<nome>` nell'API della console; il
  catalogo dei ruoli della console è il ruolo di sistema più i modelli standard. Regola «un ruolo d'account per utente»
  tolta: un utente può avere più ruoli, come già nell'API dell'azienda.
- **Notifiche**: un destinatario «per ruolo» è un ruolo qualunque dell'azienda nel database.
- Ritorno indietro: non c'è più un interruttore; si torna alla versione precedente (che legge ancora il database).

