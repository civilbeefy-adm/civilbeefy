---
paths:
  - "apps/api/src/main/**"
---

# Backend (Spring Boot)

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

## Ricettario: nuova entità

2. **Backend**: crea un pacchetto in italiano con `Entity`, `Repository`, `Dto` (con `Input`
   validato), `Service` (`@Transactional`, filtra per `ContestoTenant.require()` anche se la RLS già
   protegge: difesa in profondità), `Controller` (`@PreAuthorize("hasAuthority('…')")`, upsert
   idempotente con `PUT /{id}`, cancellazione logica idempotente con `DELETE /{id}` → `204`).
   Le letture filtrano `deleted_at IS NULL` (portalo nel nome del metodo del repository, come
   `findByTenantIdAndDeletedAtIsNullOrderByNameAsc`); l'utente arriva al servizio come
   `jwt.getSubject()` passato dal controller, per `created_by`/`updated_by`.
3. **Permesso nuovo**: dichiaralo nel catalogo con un bean `ContributoCatalogo` del tuo modulo (ADR 0035;
   `CatalogoPermessiTest` fallisce se un `hasAuthority` non è catalogato) e, se serve ai
   ruoli standard, in `accesso/ModelliRuolo.java` (con una nuova `versione`); Keycloak non ha ruoli né permessi.
4. **Funzionalità di piano nuova**: `licenze/Funzionalita.java` + console di piattaforma.

## Liste

Convenzione unica in ADR 0014: `?page=&size=&sort=&q=`, risposta `PaginaDto<T>` esplicita, indice su
`(tenant_id, campo di ordinamento)`. La paginazione **non** è il meccanismo di sincronizzazione.

## Regole

- Moduli del backend (ADR 0023): package e classi nuovi sono **in italiano**; restano in inglese solo i suffissi di ruolo tecnico (`Controller`, `Service`, `Repository`, `Dto`, `Config`, `Properties`, `Converter`, `Filter`, `Exception`, `Test`), i nomi di framework e il nome tecnico `civil-beefy`. Le dipendenze tra moduli vanno solo verso il basso (orchestrazione → dominio → trasversali → sicurezza → fondamenta) e senza cicli: lo verifica `ArchitetturaModulareTest`. Un modulo che deve reagire a un altro dello stesso livello o superiore pubblica un evento (esempio: `UtenteRegistrato`), non lo chiama. URL REST, tabelle, colonne, campi JSON e nomi dei permessi restano in inglese: sono il contratto con i client installati.
- Profilazione: in Keycloak si assegnano solo ruoli; la mappatura ruolo → permessi sta in `Ruolo`/`Permesso` (apps/api, modulo `accesso/`). Ogni endpoint dichiara il permesso con `@PreAuthorize("hasAuthority('…')")`. Un nuovo ruolo si aggiunge nel realm, in `Ruolo`, nelle etichette del frontend e nella documentazione.
- Console di piattaforma (`/console`, `/api/platform/**`, ADR 0010): solo per gli amministratori della piattaforma (realm `piattaforma`, ruolo `platform-admin`, OTP obbligatoria). Mai dati di dominio delle aziende nella console; accesso cross-tenant solo con `ContestoWorker` `platform-admin` sulle tabelle con la policy dedicata (`tenants`, `licenses`, `platform_audit`). Ogni modifica scrive in `platform_audit` (mai password). Nessun token dei dipendenti verso `/api/platform`.
- Assistente AI: i tool esposti al modello sono wrapper sottili sui servizi del dominio, eseguiti con i permessi dell'utente. Le operazioni di scrittura richiedono conferma esplicita dell'utente prima dell'esecuzione. Ogni chiamata registra tenant, utente, modello, token e costo stimato.
- Dati personali verso provider AI: inviare solo ciò che serve al task, e solo se il tenant ha un contratto di elaborazione dati e la configurazione lo consente.
- Notifiche: il codice di dominio le crea solo con `NotificaService.send(...)` (mai insert diretti); i destinatari si risolvono dalla rubrica `app_users`. La presa visione è distinta dalla lettura e si registra con l'ora del server.
- Il codice dipende solo da claim OIDC neutri (`sub`, `tenant_id`, `roles`, `aud`), mai da API specifiche di Keycloak: il prodotto viene rivenduto e il provider di identità deve restare sostituibile. Unica eccezione: la gestione utenti della console di piattaforma, isolata dietro `AmministrazioneIdentita` (implementazione `KeycloakAmministrazioneIdentita`, ADR 0010).
- Gli ID delle entità sono UUID generati dal client (preferibilmente v7).
