# Modulo Anagrafica azienda (console di piattaforma)

> Stato: confermato. Voce **1.2** di [roadmap.md](../roadmap.md). Riguarda solo la console
> `/console` (ADR 0010): i dati delle aziende clienti **come clienti commerciali**, non i loro dati
> di lavoro.

**Scopo.** Chi gestisce la piattaforma (i due amministratori) censisce le aziende che acquistano
l'applicativo: dati fiscali, referenti, numero di utenti acquistati e account amministratore.
Contratto, condizioni economiche e dashboard sono moduli successivi.

## Dove stanno i dati
Nel database principale, con la Row Level Security riservata alla piattaforma
(`app.worker = 'platform-admin'`, come `tenants` e `licenses`): le aziende non vedono queste tabelle.
Chiavi esterne solo verso `tenants`, mai verso tabelle di dominio.

## Entità e campi
- **Azienda** (già esistente, `tenants`): `id` (è il `tenant_id`), `name` = **ragione sociale**,
  `slug`, `kind`, `status`. Si aggiunge lo stato `archived` al vincolo di `status`.
- **Profilo azienda** (nuova tabella `tenant_profiles`, una riga per azienda):
  `tenant_id`, `vat_number` (P.IVA), `tax_code` (codice fiscale), `email`, `sdi_code`, `pec`,
  indirizzo (`street`, `postal_code`, `city`, `province`, `country`), `notes`.
- **Referente** (nuova tabella `tenant_contacts`): `id`, `tenant_id`, `first_name`, `last_name`,
  `email`, `phone`, `job_role` (ruolo in azienda), `is_primary`.
- **Eliminazione** (nuova tabella `tenant_deletions`, senza chiavi esterne): `tenant_id`, `name`,
  `deleted_at`, `deleted_by`, `deleted_by_name`.
- **Licenza** (già esistente, `licenses`): `max_users` è il numero di utenti acquistati.

## Regole
- **P.IVA** obbligatoria e univoca tra le aziende; formato e cifra di controllo validati.
- **Codice fiscale**, **codice SDI** (7 caratteri) e **PEC** (indirizzo email valido): formati
  validati. **Almeno uno tra SDI e PEC è obbligatorio.**
- **Referenti:** almeno uno per azienda e **uno solo principale**. Non si può eliminare l'ultimo
  referente né l'unico principale senza indicarne un altro.
- **Utenti:** il numero acquistato (`max_users`) è obbligatorio alla creazione e **modificabile**
  in qualsiasi momento dalla scheda azienda. Il limite è già applicato alla creazione degli utenti
  dell'azienda; non si può impostare un valore inferiore agli utenti già esistenti (da disattivare
  prima). Ogni modifica va nel registro.
- **Account amministratore:** alla creazione dell'azienda si crea l'utente nel realm delle
  aziende con i dati del **referente principale** (nome, cognome, email; la email è anche il nome di
  accesso), già collegato al `tenant_id`, titolare del ruolo di sistema `admin` («Amministratore di
  Sistema») nel database. La console mostra **una sola volta** la password provvisoria (si cambia al primo
  accesso). Conta come uno degli utenti acquistati. Cambiare in seguito il referente principale
  non modifica l'account.
- **Fine rapporto:**
  - *Sospendi / riattiva*: gli utenti sono bloccati, i dati restano (già esistente).
  - *Archivia*: l'azienda sparisce dall'elenco predefinito e resta consultabile; storico, pagamenti e
    contratti si conservano.
  - *Elimina definitivamente*: solo per aziende **archiviate**, con conferma digitando la ragione
    sociale. Cancella i dati dell'azienda, i suoi utenti in Keycloak e i suoi file in S3.

## Ruoli e permessi
Le operazioni della console (`/api/platform/**`) richiedono `platform:admin` (ruolo `platform-admin`, OTP
obbligatoria): i due amministratori hanno gli stessi poteri.

**Dall'app dell'azienda** (V20, [ADR 0056](../decisioni/0056-dati-azienda-dalla-proprieta.md), voce 1.15): il
permesso `company:manage` (ruolo Proprietà dalla versione 2 e ruolo di sistema) dà `GET/PUT /api/company/profile`,
cioè vedere e correggere il **solo profilo fiscale della propria azienda** (stessa validazione; P.IVA duplicata →
409; nessun inserimento né cancellazione: la riga la crea la console). Referenti, licenza e stato restano della
console. Ogni modifica effettiva scrive un avviso in `platform_notifications` (tipo `profile.updated-by-owner`,
con autore e campi cambiati prima/dopo) che la console mostra con la campanella (interrogazione ogni 15 s;
`GET /api/platform/notifications`, `POST …/{id}/read` e `…/read-all`).

**Loghi** (V40, voce 1.15b, ADR 0056 punto 7): dallo stesso popup la Proprietà carica, sostituisce o toglie il logo
verticale e quello orizzontale (PNG, JPEG o WebP, massimo 2 MB). Il file va nell'archivio S3 degli allegati con un URL
firmato (`POST /api/company/profile/logos/{vertical|horizontal}/upload-url`), poi la chiave si conferma con
`PUT …/logos/{tipo}` (`DELETE` lo toglie); `tenant_profiles` tiene solo le chiavi e il `GET` dà URL firmati di scarico.
Ogni cambio avvisa la console come gli altri campi.

## Schermate
- Elenco aziende: ragione sociale, P.IVA, stato, utenti usati / acquistati, filtro per stato
  (attive, sospese, archiviate), ricerca (ADR 0014).
- Nuova azienda: dati fiscali, utenti acquistati, referenti (almeno uno, uno principale).
- Scheda azienda: schede *Azienda* (dati e licenza), *Anagrafica* (dati fiscali e referenti),
  *Contratti*, *Utenti*, *Ruoli*, *Registro*; azioni (sospendi, archivia, elimina) nel menu *Azioni*.

## Offline
Nessuno: la console lavora solo online (`ConsoleApiService`).

## Registro e privacy
- Ogni modifica scrive in `platform_audit` (mai password).
- I referenti sono dati personali di persone fisiche: vanno in `docs/privacy-gdpr.md`.
- **Eliminazione definitiva:** `platform_audit.tenant_id` ha `ON DELETE CASCADE`, quindi il registro
  dell'azienda sparisce con lei. Sopravvive una voce minima in `tenant_deletions` (nessuna chiave
  esterna): `tenant_id`, ragione sociale, data e autore della cancellazione, nient'altro. Ordine e
  garanzie: [ADR 0031](../decisioni/0031-eliminazione-definitiva-azienda.md).

## Fuori scopo (per ora)
Contratto e documenti, prezzi e pagamenti, dashboard, più amministratori per azienda dalla console
oltre al primo.

## Fatto quando
Migrazione `V2` con RLS riservata alla piattaforma sulle tabelle nuove, backend e test di
integrazione (un'azienda non legge queste tabelle, creazione con referente e account in un'unica
operazione, `DELETE` ripetuto, eliminazione definitiva), schermate della console, voce in
`docs/console-piattaforma.md`, `docs/privacy-gdpr.md` e `docs/database.md`.
