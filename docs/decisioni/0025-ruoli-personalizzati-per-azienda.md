# ADR 0025 — Ruoli personalizzati per azienda, gestiti dalla console

- Stato: accettata (30/11/2026; la prima formulazione, con ruoli compositi del realm, è stata corretta dopo la verifica del rischio; **in parte superata dall'[ADR 0035](0035-ruoli-e-permessi-dinamici-per-azienda.md)**, accettata il 04/12/2026: resta in vigore finché la migrazione non è completata; dalla voce 2.6 i ruoli personalizzati e le assegnazioni vivono nel database e i compositi di Keycloak sono solo il percorso `ibrido`/`claim` e il punto di partenza del backfill: la loro eliminazione è uno strumento opt-in, vedi «Esito della voce 2.10» dell'ADR 0035)
- Data: 2026-11-30

## Contesto

I ruoli (`Ruolo`) e la loro mappatura sui permessi (`Permesso`) sono costanti nel codice: cambiare
cosa può fare un ruolo per **una** azienda richiede una modifica al codice e un deploy per tutti.
Serve che l'amministratore della piattaforma, dopo aver creato un'azienda, possa definire per
quell'azienda ruoli propri (combinazioni di permessi esistenti) e poi assegnarli ai suoi utenti.

Flusso voluto: crea azienda → crea ruoli dell'azienda → crea utenti → assegna i ruoli.

## Decisione

**Dove stanno i ruoli: solo in Keycloak, come ruoli del client dedicato `civil-beefy-ruoli`**
(nessuna tabella nuova, nessuna migrazione). La prima versione di questa decisione prevedeva ruoli
compositi *del realm*; la verifica descritta in «Verifica del rischio» ha mostrato che i permessi
amministrativi fini (v2) non lo permettono in modo ristretto, mentre per i ruoli di *un* client sì.

- Ogni `Permesso` è anche un ruolo del realm delle aziende, con lo stesso codice (es. `attachments:read`).
  Sono versionati in `infra/keycloak/realm`; `RealmPermessiTest` verifica che coincidano con l'enum.
  `keycloak-setup` li crea anche nelle installazioni esistenti (il realm si importa solo la prima volta).
- Un ruolo personalizzato è un ruolo **composito del client `civil-beefy-ruoli`** (client senza login,
  `bearerOnly`) il cui nome inizia con la sigla dell'azienda: `<slug>.<nome breve>` (es. `acme.contabile`).
  Il suo contenuto sono i ruoli-permesso scelti. La sigla (`SLUG`) non può contenere il punto e non cambia
  mai (`AggiornamentoTenant` non la tocca), quindi `acme.` e `acme-2.` non collidono.
- Nome breve: `[a-z0-9-]{2,40}`; il prefisso lo aggiunge il backend, la console mostra solo il nome breve.

**Come arrivano i permessi all'API**
- Il mapper `roles` del client web e desktop (`oidc-usermodel-realm-role-mapper`) espande i ruoli
  compositi, anche quelli di un client assegnati all'utente: nel token compaiono i ruoli-permesso (verificato).
  `RuoloAutoritaConverter` concede, oltre a quanto faceva, il permesso corrispondente a ogni codice del
  claim che sia un `Permesso` valido; `/api/me` elenca gli stessi permessi. Il claim resta `roles`: il
  codice dipende solo da claim OIDC neutri.
- Nessuna interrogazione del provider a ogni richiesta e nessuna cache da invalidare: un cambio di
  ruoli si applica al rinnovo del token. Quando si modifica un ruolo o se ne cambiano i permessi, si
  chiudono le sessioni degli utenti che lo hanno (come per il reset password). Anche quando a un utente si
  tolgono o aggiungono ruoli personalizzati l'effetto è al rinnovo del token.
- I ruoli personalizzati non danno `ROLE_*`: servono solo i permessi. Un utente ha sempre almeno un ruolo
  base (d'account o di sito), a cui i ruoli personalizzati si aggiungono.

**Console** (`/api/platform/tenants/{id}/roles`, solo `platform-admin`, come ADR 0010)
- `GET` elenco, `PUT /{nome}` crea o sostituisce (insieme di permessi), `DELETE /{nome}`: rifiutato
  (409) se il ruolo è ancora assegnato a qualcuno, idempotente se non esiste più (204).
- `AmministrazioneIdentita` guadagna le operazioni sui ruoli; è l'unico punto che parla con Keycloak.
  L'adattatore rifiuta (400) ogni nome che non inizi con `<slug>.` dell'azienda indicata e ogni
  assegnazione di un ruolo di un'altra azienda o inesistente: stesso isolamento che oggi vale per gli
  utenti (`belongsTo`). Keycloak non impedisce di cancellare un ruolo assegnato: il 409 è dell'adattatore.
- Gli utenti dell'azienda possono avere, oltre ai ruoli base, uno o più ruoli personalizzati.
- Ogni modifica scrive in `platform_audit` (`role.save`, `role.delete`: nome e permessi, mai dati degli utenti).
- Il catalogo (`GET /api/platform/catalog`) espone anche l'elenco dei permessi; le etichette stanno nel
  frontend (`PERMISSION_LABELS`).

## Verifica del rischio (30/11/2026, Keycloak 26.8.2)

Creare ruoli dalle Admin REST API richiede al service account `civil-beefy-platform-admin` più di
`manage-users`. Provato su Keycloak 26.8.2 in locale:

| Prova | Esito |
|---|---|
| Creare un ruolo del realm con `manage-users` | 403 |
| Idem con i permessi v2 su **tutti** i ruoli (`map-role`, `map-role-composite`, `map-role-client-scope`) | 403: per i ruoli i v2 non hanno uno scope `manage` |
| I permessi v2 sono per **risorsa** (id), non per prefisso di nome | non esprimono «ruoli che iniziano con `<slug>.`» |
| Creare un ruolo **client** con `manage` v2 su un solo client | 201; su `civil-beefy-web` 403 (anche la modifica dei redirect) |
| Ruolo client composito dei ruoli-permesso, assegnato a un utente | 204; nel token compaiono i ruoli-permesso |
| Il service account modifica il realm | 403 |

Quindi: `manage-realm` non serve e non si concede (permetterebbe di cambiare le impostazioni del
realm). Si usano i ruoli di un client dedicato, di cui il service account ha `manage`/`view` v2 per
quel solo client, più `map-role`/`map-role-composite` sui ruoli per comporli e assegnarli e il ruolo
`query-clients` per cercare il client (con i v2 l'elenco mostra solo quello). `keycloak-setup` abilita
`adminPermissionsEnabled` sul realm e crea client e permessi. Il confine tra aziende resta il prefisso del
nome, imposto dall'adattatore: i v2 non sanno esprimerlo, ma il service account non guadagna nulla di più
di quanto già poteva (con `manage-users` assegnava già qualsiasi ruolo del realm a qualsiasi utente).

La via di ripiego (definizione del ruolo in una tabella con RLS, in Keycloak solo il nome) non serve:
resta descritta sotto come alternativa scartata.

## Alternative scartate

- **Tabella `tenant_roles` + assegnazione in `app_users`**: nessun potere in più su Keycloak, ma un
  secondo posto dove vivono i ruoli e una lettura per richiesta. Non necessaria dopo la verifica.
- **Ruoli compositi del realm con `manage-realm`**: il service account potrebbe cambiare le
  impostazioni del realm. Scartato.
- **Attributi sul ruolo Keycloak con i permessi**: il token non li contiene, quindi servirebbe una
  chiamata al provider a ogni richiesta.
- **Permessi nuovi per azienda**: i permessi sono un insieme chiuso legato a `@PreAuthorize` nel codice.

## Conseguenze

- Il piano del tenant (`AbilitazioniService`) continua a prevalere: un ruolo non concede ciò che il
  piano esclude.
- Un amministratore dell'azienda non gestisce i ruoli (resta la console); la gestione lato azienda
  rientra nella voce 5.4.
- Tre punti da tenere allineati a mano: enum `Permesso`, ruoli-permesso nel realm, etichette del
  frontend. `RealmPermessiTest` copre i primi due. Le installazioni esistenti ricevono i ruoli-permesso
  da `keycloak-setup` (che legge il realm montato), quindi un `Permesso` nuovo si propaga col Deploy.
- Il `keycloak-setup` diventa necessario anche in locale (servizio nel compose di sviluppo).
- Test: isolamento tra aziende (ruolo di A non assegnabile a un utente di B), cancellazione bloccata,
  permessi del token coerenti con il ruolo.
