# Privacy, cookie e GDPR

Cosa fa Civil Beefy per la protezione dei dati, cosa resta a carico di chi vende o installa il
servizio, e cosa manca ancora. **Non è una consulenza legale**: prima di vendere il servizio fai
verificare contratti e informative da un legale o da un DPO.

## 1. Chi è chi

| Ruolo GDPR | Chi | Cosa comporta |
|------------|-----|---------------|
| **Titolare del trattamento** (art. 24) | l'**azienda cliente**, per i dati dei suoi dipendenti e dei suoi clienti | decide perché e come trattare i dati; dà l'informativa ai dipendenti |
| **Responsabile del trattamento** (art. 28) | **chi vende il servizio** (SaaS) e lo gestisce in cloud | tratta i dati solo per conto del cliente, con un contratto (DPA) |
| **Sub-responsabili** | i fornitori usati dal servizio (tabella sotto) | vanno elencati nel DPA e autorizzati dal cliente |
| **Titolare autonomo** | chi vende, per i dati dei referenti commerciali e della fatturazione | informativa propria sul sito commerciale |

Se il cliente installa Civil Beefy sui **propri** server e lo gestisce da sé, chi vende non tratta
dati personali: fornisce solo il software (resta l'eventuale assistenza con accesso ai dati, che
richiede comunque un DPA).

### Dati dei referenti delle aziende clienti (console di piattaforma)

L'anagrafica azienda (`tenant_contacts`, `tenant_profiles`, ADR 0031) contiene dati personali di persone
fisiche — nome, cognome, email, telefono e ruolo dei referenti — trattati da chi vende come **titolare
autonomo** per la gestione del rapporto commerciale. Sono visibili solo agli amministratori della
piattaforma (RLS riservata, nessuna policy per le aziende) e si cancellano con l'eliminazione definitiva
dell'azienda. Dopo l'eliminazione resta solo la voce minima in `tenant_deletions` (id, ragione sociale,
data e autore della cancellazione), senza altri dati personali. L'email dell'account `<sigla>.admin` è
copiata nel provider di identità e si cancella con l'azienda.

### Condizioni economiche e pagamenti (console di piattaforma)

Prezzi, scadenze e incassi di ogni azienda (`tenant_pricing`, `tenant_payment_*`, ADR 0033) sono dati contabili
del venditore, visibili solo agli amministratori della piattaforma (RLS riservata). Non contengono dati
personali, salvo i nomi degli amministratori che li hanno registrati. A differenza degli altri dati dell'azienda
**non si cancellano con l'eliminazione definitiva** (storico contabile): restano le righe economiche e
`tenant_economic_holders` (ragione sociale e P.IVA). Il tempo di conservazione va fissato con il consulente.
Il riepilogo giornaliero dei pagamenti (nome dell'azienda e importi) va per email solo agli indirizzi di
`CIVIL_BEEFY_PLATFORM_ALERT_EMAILS` e resta nella coda `platform_email_outbox` (solo piattaforma) per 90 giorni dopo l'invio, poi il processo giornaliero la cancella.

### Contratti delle aziende clienti (console di piattaforma)

I contratti firmati (`tenant_contracts`, `tenant_contract_files`, bucket S3 dell'amministrazione, ADR 0032)
possono contenere dati personali dei firmatari e dei referenti. Sono trattati da chi vende per la gestione
del rapporto commerciale (stesso trattamento dell'anagrafica, da riportare nel registro dei trattamenti).
Li vedono solo gli amministratori della piattaforma, con URL firmati di 10 minuti e download sempre in
`attachment`; ogni caricamento e scarico è nel registro delle operazioni, senza URL né contenuto. Con l'azienda
sospesa o archiviata si conservano (obblighi contrattuali e fiscali); si cancellano, dal database e dal bucket,
con l'eliminazione definitiva dell'azienda. Il bucket va incluso nel piano di backup e nei tempi di conservazione.

### Sub-responsabili tipici di un'installazione SaaS

| Fornitore | Servizio | Dati | Dove |
|-----------|----------|------|------|
| Fornitore cloud (hosting) | macchina, dischi, backup | tutti i dati dell'applicazione | regione scelta (es. Torino) |
| Servizio SMTP (es. Brevo) | invio email delle notifiche | email, nome, testo della notifica | da verificare nel DPA del fornitore |
| Provider AI (solo se attivo l'assistente) | risposte dell'assistente; lettura delle foto dei DDT (voce 1.14b, ADR 0044) | solo i dati necessari alla richiesta, se il tenant ha un DPA e la configurazione lo consente. Per i DDT: le foto/PDF della bolla e i nomi dei materiali dell'elenco, nessun dato di persone (la bolla può riportare nomi di autisti o firme: è il documento stesso) | da verificare |
| GitHub | codice e pipeline | **nessun dato personale dei clienti** | — |

## 2. Cookie e dati sul dispositivo

Civil Beefy usa **solo cookie tecnici**: secondo le Linee guida del Garante (provvedimento del
10 giugno 2021) **non serve il banner di consenso**, serve solo l'informazione. È nella pagina pubblica
**`/privacy`** («Privacy e cookie»), raggiungibile dalla pagina di accesso e dal menu utente.

| Nome | Tipo | Chi lo imposta | Scopo | Durata |
|------|------|----------------|-------|--------|
| `AUTH_SESSION_ID`, `KC_RESTART` | cookie tecnico | Keycloak | procedura di accesso in corso | durante l'accesso |
| `KEYCLOAK_IDENTITY`, `KEYCLOAK_SESSION` | cookie tecnico | Keycloak | sessione di accesso (SSO) | fino all'uscita, al massimo 10 ore |
| `KEYCLOAK_REMEMBER_ME` | cookie tecnico | Keycloak | ricorda il nome utente, solo se l'utente sceglie «Ricordami» | persistente |
| `KEYCLOAK_LOCALE` | cookie tecnico | Keycloak | lingua della pagina di accesso | sessione |
| `oidc.*` | sessionStorage | web app | token di accesso | chiusura della scheda o uscita |
| `oidc.*` (stato del login) | localStorage | web app | dati temporanei della procedura di accesso | rimossi a fine accesso |
| database `civil-beefy` | IndexedDB | web app | copia offline delle notifiche e dei dati di dominio, modifiche in attesa; cantiere corrente scelto nell'intestazione (ADR 0064); foto e allegati scattati senza connessione (in attesa di invio) e file aperti di recente (cache, max 100 MB) | **cancellato all'uscita** o se accede un altro utente |
| `civil-beefy.tema` | localStorage | web app e app installate | modalità chiara/scura scelta dall'utente | fino a quando non la cambia |
| `civil-beefy.layout` | localStorage | web app e app installate | disposizione del menu (laterale, superiore o pannello) e barra laterale ridotta, estesa o chiusa, scelte dall'utente | fino a quando non la cambia |
| `civil-beefy.utenti.pagina` | localStorage | web app e app installate | quanti utenti mostrare per pagina nella pagina Utenti (20, 50 o 100) | fino a quando non la cambia |
| `civil-beefy.personale.pagina` | localStorage | web app e app installate | quante persone mostrare per pagina nell'Elenco personale (20, 50 o 100) | fino a quando non la cambia |
| `civil-beefy.serverUrl`, `civil-beefy.config` | localStorage | app desktop | server dell'azienda e sua configurazione | fino a «Cambia server» |

Nessun cookie di profilazione, nessuno strumento di statistica, nessun contenuto di terze parti:
font (Inter e Archivo) e icone (Material Symbols) sono inclusi nell'app. Eccezione possibile: un **logo del
cliente su un altro dominio** (`BRAND_LOGO_URL`) fa arrivare a quel dominio l'IP di chi apre l'app:
meglio ospitarlo sullo stesso sito.

**Dashboard (voci 1.8b e 1.8d, [ADR 0048](decisioni/0048-numeri-della-dashboard.md))**: nessun archivio nuovo oltre a
IndexedDB (tabelle `dashboard_views`, l'ultima risposta di ogni blocco per mostrarla senza rete, e
`dashboard_preferences`, la disposizione dei blocchi; svuotate all'uscita come le altre). I numeri economici
(importi, fatturato, costi) arrivano e si salvano solo per chi ha i permessi «Numeri» e «Costi operativi».

**Microfono e posizione (voci 1.13b e 1.13c, [ADR 0047](decisioni/0047-lista-da-fare-e-racconti-a-voce.md))**:
nessun archivio nuovo oltre a IndexedDB (tabelle `todo_tasks`, `todo_task_outcomes`, `todo_task_views`,
`daily_report_dictations`, svuotate all'uscita come le altre). Il microfono si usa solo durante la registrazione
del racconto del rapportino (WAV registrato sul dispositivo, inviato come allegato); la posizione GPS solo con
«Usa la mia posizione» in un compito (coordinate salvate sul compito). L'audio va al fornitore IA configurato solo
se il tenant ha l'assistente IA abilitato, ed è **cancellato dallo storage alla chiusura del rapportino**: resta il
testo. La voce è un dato personale: chi vende il servizio deve indicarlo nell'informativa ai dipendenti e nel
contratto di trattamento con il fornitore IA. Il link «Apri la posizione» porta a OpenStreetMap solo quando
l'utente lo tocca.

**Passkey (facoltative)**: l'accesso con passkey non aggiunge cookie né archivi nel browser. La chiave
**pubblica** è conservata da Keycloak insieme all'utente; la chiave **privata** non lascia il
dispositivo (o il gestore di passkey dell'utente). Non si registrano dati biometrici: la verifica
(impronta, volto, PIN) avviene sul dispositivo ([ADR 0026](decisioni/0026-passkey-facoltativa.md)).

**Regola per gli sviluppi futuri**: un nuovo cookie o archivio nel browser va aggiunto alla pagina
`/privacy` (`apps/web/src/app/features/privacy`) e a questa tabella. Strumenti di statistica, mappe,
video o font esterni richiederebbero il **banner di consenso**: vanno evitati o discussi prima.

### Dati offline legati all'utente

Il database locale contiene dati personali. Per non lasciarli a chi usa lo stesso PC dopo:

- registra a quale utente appartiene (`tenant_id:sub`); se sullo stesso browser accede un altro
  utente, viene **svuotato prima** di mostrare qualsiasi pagina;
- all'**uscita** viene sempre svuotato; se ci sono modifiche non ancora inviate (offline) l'app le
  invia o chiede conferma prima di cancellarle;
- nell'app desktop «Cambia server» cancella anche i dati locali.

## 3. Misure tecniche già presenti (art. 25 e 32)

| Misura | Dove |
|--------|------|
| Separazione dei dati tra aziende con **Row Level Security** su PostgreSQL; l'app usa un utente non superuser | `apps/api`, migrazioni Flyway, ADR 0001 |
| Ogni endpoint verifica **ruolo** e **piano**; i dati sono filtrati per azienda e utente | `@PreAuthorize`, `AbilitazioniService` |
| **HTTPS** obbligatorio con HSTS; solo le porte 80/443 esposte | Caddy, `infra/deploy/cloud` |
| Login con **Authorization Code + PKCE**, token in sessionStorage | `oidc-client-ts`, Keycloak |
| **Password** di almeno 10 caratteri, diverse da nome utente ed email; **blocco** dopo 10 tentativi falliti | realm `civil-beefy` |
| **Passkey** facoltativa (WebAuthn) accanto alla password: chiave pubblica in Keycloak, privata sul dispositivo | realm `civil-beefy`, ADR 0026 |
| Sessione: scade dopo **30 minuti** di inattività, al massimo **10 ore** | realm `civil-beefy` |
| **Registro degli accessi** (login riusciti e falliti, IP) conservato **90 giorni**; registro delle operazioni degli amministratori | realm `civil-beefy` (eventi) |
| Amministrazione della piattaforma con account separati, **OTP obbligatoria**, nessun accesso ai dati di dominio delle aziende, **registro delle operazioni** (`platform_audit`) | console di piattaforma, ADR 0010 |
| **Errori dell'API** nella console: solo modello del log, classi e righe dello stack, azienda e identificativo della richiesta; mai valori dei parametri, corpi, intestazioni, token né messaggi delle eccezioni; email e token mascherati; **30 giorni** poi cancellazione automatica | console di piattaforma, ADR 0034 |
| **Log dell'applicazione** (Loki, ADR 0037): i log JSON dell'API non contengono email, nomi né testi inseriti dagli utenti (solo identificativi `tenant_id`, `request_id`, UUID); i messaggi delle eccezioni, che possono riportare il valore di un vincolo violato o l'indirizzo rifiutato dall'SMTP, sono esclusi dagli stack trace e il log di Hibernate sulle violazioni è spento; per Keycloak e gli altri container Alloy maschera email, nome utente e IP. Base giuridica: interesse legittimo alla sicurezza e al funzionamento del servizio (art. 6.1.f). **14 giorni** poi cancellazione automatica (metriche, senza dati personali, 30 giorni); accesso solo agli amministratori della piattaforma dalla rete amministrativa; senza backup | `osservabilita/`, `compose.yml` |
| Sospensione immediata di un'azienda; disattivazione di un utente con chiusura delle sessioni | console di piattaforma |
| Dischi della macchina **cifrati** dal fornitore cloud | infrastruttura |
| Nessun segreto nel codice; segreti di produzione solo sulla macchina e nei GitHub Secrets | `CLAUDE.md` |
| Dati personali verso l'AI solo se necessari e con DPA del tenant | modulo `ia/` |

Il realm si importa solo al **primo avvio** di Keycloak. In un'installazione già esistente le nuove
impostazioni (es. eventi) vanno attivate anche dalla console: *Realm settings → Events*.

## 4. Cosa deve fare chi vende il servizio (fuori dal software)

1. **Contratto di responsabile del trattamento (DPA, art. 28)** con ogni cliente: oggetto, durata,
   tipi di dati, misure di sicurezza (sezione 3), elenco dei sub-responsabili, assistenza per i
   diritti degli interessati, restituzione o cancellazione dei dati a fine contratto, audit.
2. **DPA con i propri fornitori** (hosting, SMTP, AI): accettare quelli standard dei fornitori e
   verificare dove trattano i dati (preferibilmente UE).
3. **Registro dei trattamenti come responsabile** (art. 30, par. 2).
4. **Procedura per le violazioni di dati** (data breach): avvisare il cliente senza ritardo (il
   cliente ha 72 ore per notificare il Garante). Tieni un registro delle violazioni.
5. **Informativa privacy** del sito commerciale e **condizioni d'uso** del servizio: configurabili
   nell'app con `LEGAL_PRIVACY_URL` e `LEGAL_TERMS_URL`, mostrate nella pagina `/privacy`.
6. **Modello di informativa per i dipendenti** del cliente (la dà il cliente come titolare): utile
   fornirlo insieme al contratto, con la descrizione dei dati trattati da Civil Beefy.
7. **Backup**: cifrati, in UE, con tempi di conservazione scritti nel DPA (es. 14 giorni, come nella
   guida di deploy). Prova periodicamente il ripristino.
8. **Accessi alla produzione**: solo persone autorizzate, chiavi SSH personali, amministratori
   Keycloak nominativi; valuta l'autenticazione a due fattori per gli amministratori.

## 5. Diritti degli interessati: come si fa oggi

| Richiesta | Come |
|-----------|------|
| **Accesso / copia dei dati** di un dipendente | profilo in Keycloak (console) e, nel database, `app_users`, le notifiche ricevute e i record che ha creato o modificato (colonne `created_by`/`updated_by` delle tabelle di dominio) |
| **Rettifica** | nome ed email in Keycloak (l'app li aggiorna al successivo accesso) |
| **Cancellazione** di un dipendente | in Keycloak: disattivare o eliminare l'utente; nel database: `DELETE FROM email_deliveries WHERE tenant_id = '…' AND user_id = '…'` e `DELETE FROM app_users WHERE tenant_id = '…' AND user_id = '…'` (cancella anche le sue ricevute di lettura); poi azzerare le tracce di chi ha scritto, una tabella di dominio per volta (ad esempio `UPDATE attachments SET created_by = NULL WHERE created_by = '…'`) e lo stesso per `updated_by`. `user_id` è l'ID dell'utente in Keycloak |
| **Fine contratto di un cliente** | `DELETE FROM tenants WHERE id = '…'`: cancella a cascata tutti i dati dell'azienda; poi eliminare i suoi utenti in Keycloak. I backup scadono secondo la conservazione |

Le operazioni sul database si fanno sulla macchina, con l'utente amministratore del database
(vedi [gestione-utenti-e-aziende.md](gestione-utenti-e-aziende.md)).

## 6. Cosa manca ancora (da pianificare)

- **Esportazione e cancellazione dal software** (area amministrativa) invece che con SQL: dati di
  un dipendente, chiusura di un'azienda con esportazione finale.
- **Conservazione** automatica: cancellazione delle notifiche e della coda email più vecchie di un
  periodo definito nel DPA.
- **Registro delle operazioni** nell'applicazione (chi ha modificato cosa), oltre agli eventi di Keycloak:
  oggi le tabelle di dominio dicono solo chi ha scritto per **ultimo** (`created_by`/`updated_by`,
  [ADR 0018](decisioni/0018-cancellazione-logica.md)), non lo storico.
- **Conservazione dei record cancellati**: la cancellazione dall'applicazione è logica (`deleted_at`),
  quindi la riga resta per poter propagare la cancellazione ai dispositivi offline. Serve una regola che
  stabilisca dopo quanto tempo il record viene cancellato per davvero; la cancellazione su richiesta
  dell'interessato (art. 17) resta una cancellazione fisica, da fare con SQL come sopra.
- **Autenticazione a due fattori** obbligatoria per il ruolo `admin` (Keycloak la supporta già:
  *Authentication → Required actions → Configure OTP*).
- **Backup fuori dalla macchina** (oggi la guida li salva sulla stessa macchina).
- Esportazione dei dati di un'azienda dalla console (oggi: backup o SQL).

**Contabilità (voci 1.17a-b, [ADR 0049](decisioni/0049-contabilita-costi-industriali-e-sal-subappaltatori.md))**:
nessun archivio nuovo oltre a IndexedDB (tabelle `site_costs`, `subcontract_sals`, `accounting_views`, svuotate
all'uscita come le altre); il cantiere è quello corrente dell'intestazione (ADR 0064), salvato in IndexedDB. I costi industriali
contengono il costo orario delle persone moltiplicato per le ore: li vede solo chi ha la voce «Costi industriali»
(Proprietà, Manager, Amministrativo), non il capocantiere. Nessun dato va a fornitori esterni.
Le voci 1.17c-d ([ADR 0050](decisioni/0050-contabilita-attiva-e-situazione-cantiere.md)) aggiungono solo le
tabelle IndexedDB `active_documents` e `site_statements` (documenti verso il committente e situazioni del cantiere,
svuotate all'uscita); l'Excel si crea nel browser, senza servizi esterni.
