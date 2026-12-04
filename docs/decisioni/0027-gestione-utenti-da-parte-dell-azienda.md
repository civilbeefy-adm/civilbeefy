# ADR 0027 — Gestione degli utenti da parte dell'azienda cliente

- Stato: accettata
- Data: 2026-11-30
- Voce di roadmap: 5.4
- Aggiornamento (ADR 0035, voci 2.5–2.10): la regola «almeno un ruolo d'account o di sito, al più uno per gruppo» è **abolita**; i ruoli e le assegnazioni degli utenti stanno nel database (`tenant_roles`, `user_roles`) e un utente può avere più ruoli, personalizzati compresi. Keycloak conserva solo identità e credenziali. Il resto di questa ADR (inviti, disattivazione, protezioni, `audit_utenti`) resta valido.

## Contesto

Fino a ora gli utenti di un'azienda li crea solo l'amministratore di piattaforma, dalla console
(ADR 0010), con una password provvisoria da comunicare a mano. L'azienda cliente deve poter invitare,
cambiare i ruoli e disattivare i propri dipendenti da sola. La voce 5.15 (ruoli personalizzati creati
dall'azienda dall'app) verrà dopo e si appoggerà alla stessa struttura.

## Decisione

**Chi può**: solo chi ha il permesso `users:manage` (oggi il ruolo `admin` dell'azienda). La console di
piattaforma resta per l'amministratore di piattaforma e continua a funzionare come prima.

**L'azienda viene sempre dal token.** `/api/users/**` non accetta un id di azienda né nell'URL né nel
body: il servizio usa `ContestoTenant`. Il confine verso le altre aziende è lo stesso della console,
imposto da `AmministrazioneIdentita`: l'appartenenza dell'utente (attributo `tenant_id`, altrimenti
404 senza rivelare altro) e il prefisso `<sigla>.` dei ruoli personalizzati (ADR 0025).

**Endpoint** (tutti `@PreAuthorize("hasAuthority('users:manage')")`):

| Metodo | Percorso | Cosa fa |
|---|---|---|
| GET | `/api/users` | utenti dell'azienda |
| GET | `/api/users/roles` | ruoli base (con il gruppo account/sito) e personalizzati dell'azienda |
| POST | `/api/users` | invita: crea l'utente senza password e gli manda il link |
| PUT | `/api/users/{id}` | `enabled` e/o `roles` (assenti = invariati) |
| POST | `/api/users/{id}/invite` | reinvia il link |

La 5.15 aggiungerà `/api/users/roles/{nome}` con la stessa struttura e lo stesso adattatore.

**Inviti**: l'utente nasce in Keycloak senza credenziali e riceve l'email di Keycloak
(`execute-actions-email`, azione `UPDATE_PASSWORD`, link valido 72 ore): sceglie la password da solo,
nessuna password passa dall'amministratore e l'API non ne conosce una. Si usa l'SMTP del realm, non
`NotificaService`: l'invitato non è ancora nella rubrica `app_users`, da cui `NotificaService`
risolve i destinatari. `keycloak-setup` configura l'SMTP del realm dalle stesse variabili
`SMTP_*`/`MAIL_FROM` delle notifiche (nessuna variabile nuova). Se la posta non parte l'utente esiste
già: l'API risponde 201 con `invitoInviato: false` e il motivo, e l'invito si reinvia (`/invite`, solo per utenti attivi), senza ricreare nulla.

**Limite di utenti**: vale `maxUsers` del piano corrente del tenant (`AbilitazioniService`); oltre,
409. Gli utenti disattivati contano (come in console).

**Disattivazione**: `enabled=false` e chiusura immediata delle sessioni dell'utente in Keycloak. I
token già emessi restano validi fino alla scadenza (pochi minuti): è la stessa garanzia della console.
È idempotente (ripeterla non ha effetti né duplica il registro). I dati dell'utente restano.

**Protezioni**: un amministratore non può disattivarsi né togliersi il ruolo `admin` (altrimenti
potrebbe chiudere fuori se stesso) e l'azienda non può restare senza un amministratore attivo (409). Il controllo è serializzato per azienda con un lock in memoria: protegge dalle richieste concorrenti sulla stessa istanza dell'API (con più istanze la finestra resta, e la console di piattaforma è il ripiego).

**Ruoli**: stesse regole della console, ora in un solo punto (`AmministrazioneIdentita.validaRuoli`):
almeno un ruolo d'account o di sito, al più uno per gruppo, più i personalizzati dell'azienda.

**Registro**: tabella `audit_utenti` (migrazione V22) con RLS: chi ha invitato, cambiato ruoli,
attivato o disattivato, reinviato l'invito. Mai password. `platform_audit` resta della console.

**Modulo**: nuovo `utenti/` (livello orchestrazione). `piattaforma/identita` diventa il modulo
`identita/` al livello sicurezza, perché lo usano sia `piattaforma/` sia `utenti/` (un modulo non può
dipendere da uno dello stesso livello senza rischiare cicli). La configurazione del client di servizio
resta sotto `civil-beefy.platform.keycloak.*` (nessuna variabile cambia), ma la legge `IdentitaProperties`.

**Frontend**: pagina `/utenti` (`users:manage`), solo online come la console: sono chiamate al provider
di identità, non dati di dominio, quindi niente outbox né Dexie (eccezione alla regola delle scritture
offline, come `ConsoleApiService`).

## Conseguenze

- Il service account di Keycloak non cambia: aggiungere `execute-actions-email` non richiede permessi
  nuovi oltre a `manage-users`.
- Senza `SMTP_HOST` gli inviti non partono (errore esplicito). Il ripiego è la console di piattaforma,
  che dà ancora una password provvisoria.
- Un cambio di ruoli o la disattivazione si applicano al rinnovo del token, non all'istante (salvo le
  sessioni chiuse alla disattivazione).

## Alternative scartate

- **Password provvisoria mostrata all'amministratore dell'azienda** (come in console): la vede una
  persona in più e va comunicata fuori banda.
- **Email dall'API con `NotificaService`**: richiede che il destinatario sia già in `app_users`.
- **Endpoint con l'id dell'azienda nell'URL**: aprirebbe la porta a errori di autorizzazione; l'azienda
  viene solo dal token.
