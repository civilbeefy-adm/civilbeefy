# CLAUDE.md — civil-beefy (prodotto: Civil Beefy)

Il nome del prodotto mostrato agli utenti è «Civil Beefy» (iniziali maiuscole). `civil-beefy` è
il nome tecnico (repository, pacchetti Java, realm e client Keycloak, database, variabili): non va
sostituito, perché lo usano configurazioni, token e installazioni esistenti.

## Stack
- Backend: Spring Boot (Java 21, Maven) in apps/api, PostgreSQL, Flyway per le migrazioni.
- Frontend: Angular con Angular Material (layout per PC), web senza service worker (ADR 0057), Dexie per il database locale in apps/web.
- Identità: Keycloak 26 (OIDC), realm versionato in infra/keycloak/realm; utenti demo solo in infra/keycloak/dev. Frontend con oidc-client-ts (Authorization Code + PKCE).
- Infrastruttura locale: infra/docker/compose.yml (compatibile con Docker e Podman).
- Infrastruttura cloud: un server Linux (VPS) creato dal pannello del fornitore e configurato dal workflow Prepara server. Terraform è stato rimosso (ADR 0007, superata).
- AI: modulo `ia/` in apps/api, provider-agnostico. Assistente chat nel frontend in `features/assistente`.
- Multi-tenant: ogni tenant è un'azienda cliente oppure un tenant demo. Un'unica istanza serve più tenant, con Row Level Security su PostgreSQL.

## Ambiente di lavoro

- Il progetto gira in Claude Code sul web, con GitHub collegato. `gh` è preconfigurato per la rete della sessione: preferiscilo a `curl` per le operazioni GitHub.
- A ogni avvio di sessione l'hook `SessionStart` (`.claude/hooks/session-start.sh`) stampa branch,
  pull request aperta, lavagna dei task (in corso, liberi compatibili) e primo numero Flyway libero: parti da
  quelle righe invece di ricostruire lo stato con `git log` e letture di file.
- Il repository del progetto è `<owner>/civil-beefy`, privato. Se il repository non esiste ancora, crealo solo quando l'utente lo chiede esplicitamente nel task.
- Più sessioni in parallelo: lo stato dei task sta nella lavagna (issue GitHub, `/coordina`, `.github/scripts/task.sh`, ADR 0051). Prendi un task prima di lavorarci, uno alla volta; `CLAUDE_UTENTE` dice chi sei.
- Le modifiche si fanno su branch dedicati (`feat/…`, `fix/…`, `chore/…`), non direttamente su `main`.
- La CI deve passare prima di proporre la merge; nessuna installazione in produzione senza approvazione umana. Il resto (workflow, deploy, variabili) è in `.claude/rules/infra.md`, che si carica quando tocchi quei file.
- Le regole per area stanno in `.claude/rules/` (db, api, api-test, web, keycloak, infra, desktop-android) e si caricano da sole quando leggi o modifichi file di quell'area: qui restano solo quelle valide sempre.
- Per integrare il lavoro apri una pull request con `gh pr create`: titolo in stile Conventional Commits, descrizione con cosa cambia, perché, e come è stato testato.

## Prodotto e lavoro da fare

Questo repository ha la **base** (tenant, identità, piattaforma, sincronizzazione, notifiche, allegati,
assistente) e i moduli di dominio già costruiti (stato di ciascuno in `docs/moduli/` e `docs/roadmap.md`).
Indice di tutta la documentazione: `docs/README.md`. Il lavoro da fare, diviso in pull request, è
in `docs/roadmap.md`: è la fonte di verità, va aggiornata nella stessa PR che completa una voce.
Ogni modulo ha un file in `docs/moduli/` (modello: `_modello.md`): si conferma prima del codice.
Il prototipo di Alex (comportamento di ogni modulo, ruoli, regole di calcolo) è riassunto in `docs/riferimenti/prototipo-beta-inventario.md`: è la fonte delle schede, non un requisito.

## Mappa del codice

| Dove | Cosa c'è |
|------|----------|
| `apps/api/src/main/java/it/civilbeefy/api/` | Monolite modulare, un pacchetto per modulo, in italiano (ADR 0023). Dall'alto in basso: orchestrazione `sincronizzazione/`, `piattaforma/` (console), `utenti/` (utenti dell'azienda, ADR 0027), `demo/`, `errori/` (gestore errori API), `configurazione/`, `salute/`, `registroerrori/` (errori dell'API nella console, ADR 0034); dominio (un pacchetto per entità: `attrezzature/`, `cantieri/`, `maestranze/`, `materiali/`, `rapportini/`, `contabilita/`…; i nuovi si aggiungono qui, vedi il ricettario); trasversali `notifiche/`, `allegati/`, `ia/`, `osservabilita/`, `rilasci/` (download APK), `contratti/` (contratti delle aziende nella console: metadati e bucket S3 dedicato; l'orchestrazione sta in `piattaforma/`), `economia/` (condizioni economiche, scadenze e incassi nella console, storico senza chiavi esterne, ADR 0033); `dashboard/` (dashboard clienti e costi nella console, solo `platform:admin`, voce 1.4); sicurezza `accesso/` (ruoli→permessi), `licenze/` (piani, licenze offline), `identita/` (unico accesso a Keycloak per utenti e ruoli); fondamenta `tenant/` (tenant dal JWT, RLS), `condiviso/` (`PaginaDto`) |
| `apps/api/src/main/resources/db/migration/` | migrazioni Flyway: `V1` è la baseline della base, le nuove partono da `V2` |
| `apps/api/src/test/java/` | test di integrazione con Testcontainers; `TestIntegrazioneBase`, `DatiDiTest`, `JwtDiTest` sono la base da riusare |
| `apps/web/src/app/core/` | `auth/`, `profile/` (permessi), `entitlements/` (piano), `sync/` (outbox), `notifications/`, `privacy/`, `branding/`, `config/`, `layout/` |
| `apps/web/src/app/features/` | una cartella per pagina (per una nuova entità parti da una pagina esistente, ad esempio `features/utenti/`) |
| `apps/web/src/app/db/db-locale.ts` | schema Dexie (IndexedDB) |
| `infra/docker/` | compose per lo sviluppo, Dockerfile web, nginx |
| `infra/deploy/cloud/` | compose di produzione, `.env.example`, `prepare-server.sh`, Caddyfile |
| `docs/decisioni/` | ADR: leggi quello pertinente prima di cambiare una scelta architetturale |

## Ricettario (nuova entità di dominio)

Un'entità attraversa quattro aree; le regole di ciascuna si caricano da sole quando tocchi quei file
(`.claude/rules/`): **db** (migrazione con `add_sync_columns` + `enable_tenant_rls`), **api** (pacchetto in italiano,
`@PreAuthorize`, permesso nel catalogo), **web** (feature, rotta con guard, Dexie con nuova `version()` e `clear()`,
scritture solo da `enqueue()`), **api-test** (isolamento tenant, `DELETE` idempotente). Parti da un'entità simile già
costruita (ad esempio `attrezzature/`). Liste: ADR 0014. Documentazione: README moduli, `docs/architettura.md`, ADR.

### Comandi

```bash
cd apps/api && ./mvnw -q test -Dtest=NomeDelTest   # un solo test, non tutta la suite
cd apps/api && ./mvnw -q -DskipTests package
cd apps/web && npm test -- --watch=false
cd apps/web && npm run lint && npm run format:check
cd apps/web && npm run build -- --configuration production
```

## Lavorare in modo efficiente in questo repository

- **Spesa minima, resa massima**: a parità di affidabilità, scegli sempre l'opzione più economica
  (in token, tempo, chiamate). Non duplicare lavoro già fatto in sessione, non rileggere file già
  letti, non rilanciare una build o un test già passati senza un motivo concreto per dubitarne.
- **Una pull request = una voce di `docs/roadmap.md` = una sessione.** Se non ci sta, va spezzata
  nella roadmap prima di iniziare.
- **Non cercare dove sta una cosa**: usa la mappa qui sopra e i percorsi indicati nel prompt.
- **Test mirati**, non la suite intera: i test di integrazione avviano PostgreSQL con Testcontainers
  e costano minuti. La suite completa la esegue la CI.
- **Output lungo su file**, non a schermo: `… > /tmp/out.log 2>&1; tail -30 /tmp/out.log`.
  Vale per build, test e log dei container.
- **Prima il piano** sulle voci grandi, poi il codice.
- **Chiusura di ogni PR**: `/code-review` + `/simplify`, ma il livello con sub-agenti (4 per
  `/simplify`, 8 angoli per `/code-review` `high`) è il **default più costoso, non quello
  predefinito**. Fai tu stesso, in un solo passaggio e senza sub-agenti, la revisione di:
  aggiungere permessi a ruoli già esistenti, copiare la struttura di un'entità già costruita
  (un'entità già costruita sul modello della precedente), un fix a un fix. Il livello pieno con sub-agenti serve solo
  quando la PR **introduce ex novo** RLS su una tabella nuova, allegati, fatturazione o pagamenti
  — non quando li estende o li collega a qualcosa già esistente. `/security-review` sulle voci
  marcate 🔐 nella roadmap.
- **Documentazione a fine sviluppo**: prima della revisione, se la PR cambia il comportamento di un modulo, tabelle, variabili di produzione o la struttura dei pacchetti, lancia `doc-allineatore` (aggiorna solo `docs/`); per una modifica piccola basta fare tu la riga giusta e `controlla-doc.sh`. Ordine di chiusura: test mirati → `controlla-regole.sh` → documentazione → revisione → PR.
- **Una sessione, una storia**: non incatenare più storie nella stessa sessione — ogni storia
  nuova in una sessione già lunga eredita tutta la cronologia precedente, anche quando non serve
  più. Chiudi la sessione a PR aperta (o mersa) e aprine una nuova per la prossima voce.
- **Log lunghi**: mai l'output intero in contesto. Scarica su file e usa `grep` per l'errore
  specifico (es. `Caused by:`, `\[ERROR\]`); per un log CI già troppo grande per un tool, salvalo
  su file e filtralo con `grep`/`sed`, non rileggerlo per intero.
- **Agenti di progetto** (`.claude/agents/`, ADR 0053): `ricercatore-ci` (log di CI → causa in 15 righe, modello leggero), `revisore` (sola lettura, giudizio sulla diff; modalità sicurezza per le 🔐), `analista-progettista` (scheda modulo e piano, prima del codice), `doc-allineatore` (a fine sviluppo aggiorna `docs/` secondo la diff). Un agente riparte da zero: usalo solo dove isola rumore o dà un parere indipendente, non per lavoro che puoi fare direttamente.
- Dopo aver aperto la PR, **iscriviti alla sua attività** per correggere i fallimenti della CI
  quando arrivano, senza attendere né ricontrollare a vuoto.

## Regole
- Nessun segreto nel repository. Le credenziali arrivano da variabili d'ambiente o da GitHub Secrets.
- Ogni modifica al database passa da una migrazione Flyway nuova. Non modificare migrazioni già applicate.
- Ogni tabella di dominio ha `tenant_id NOT NULL` e la Row Level Security attiva. Nessuna query bypassa il tenant corrente, e non si usano connessioni con ruolo superuser dall'applicazione.
- Ogni endpoint filtra i dati per tenant e per utente autenticato. Nessun endpoint restituisce dati di altri tenant o di altri utenti senza autorizzazione esplicita.
- Le funzionalità si controllano sempre nel backend con `AbilitazioniService` (piano del tenant) e con i permessi del ruolo. Il frontend nasconde la UI ma non è una protezione.
- Il codice dipende solo da claim OIDC neutri (`sub`, `tenant_id`, `roles`, `aud`), mai da API specifiche di Keycloak: il prodotto viene rivenduto e il provider di identità deve restare sostituibile. Unica eccezione: la gestione utenti della console di piattaforma, isolata dietro `AmministrazioneIdentita` (implementazione `KeycloakAmministrazioneIdentita`, ADR 0010).
- La configurazione di un'installazione (URL, client, chiavi pubbliche) arriva da variabili d'ambiente o da `config.json`, mai ricompilando: la stessa build serve clienti diversi.
- Le feature flag tecniche e gli entitlement commerciali sono concetti distinti: non usare un flag per decidere cosa include un piano.
- Le licenze offline sono token firmati. La chiave privata non sta mai nel repository né nell'app distribuita.
- Gli ID delle entità sono UUID generati dal client (preferibilmente v7).
- Prima di concludere un task: build e test del modulo toccato devono passare, e `.github/scripts/controlla-regole.sh` e `.github/scripts/controlla-doc.sh` senza errori (controlli meccanici a costo zero, ADR 0052: regole di codice; link e tabelle della documentazione).
- Aggiorna sempre la documentazione nello stesso branch del codice: README (avvio e comandi), docs/architettura.md, un ADR in docs/decisioni/ per le scelte nuove, i README dei moduli in infra/ e apps/.
- Commit con Conventional Commits in italiano o inglese, coerente con lo storico.
- Creare repository e fare `push` è consentito solo se il task lo chiede. Non fare push diretti su `main`: usa un branch e una pull request.
- Non stampare, copiare o committare token GitHub. I segreti per il deploy si impostano dall'interfaccia GitHub o con `gh secret set` da parte dell'utente, mai scritti nel codice.
- Non committare `.env` né file con credenziali. Se li trovi tracciati, fermati e segnalalo.
