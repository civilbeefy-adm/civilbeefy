# ADR 0055 — PowerSync come motore di sincronizzazione offline

- **Stato**: rifiutata (2026-11-30): si tiene Dexie + outbox e si rafforzano con i test offline
- **Numero**: era 0028, doppio con l'ADR 0028 sull'app iOS; rinumerata l'11/12/2026 (nessun'altra modifica al testo).
- **Data**: 2026-11-30

## Contesto

Il prodotto si usa anche senza campo (cantieri, trasferte), dal telefono (Tauri/Android) e dal PC. Oggi la
sincronizzazione è nostra: Dexie + outbox (invio al ritorno della rete) + `GET /api/sync/changes`
con cursore e tombstone (ADR 0008, 0018; roadmap 1.1–1.3 ✅). Manca la gestione dei conflitti (1.5)
e ogni entità nuova richiede codice di sync lato client e lato server.

PowerSync è un servizio che replica Postgres (replica logica) verso un SQLite sul dispositivo,
filtrando i dati per utente con *sync rules*; le scritture locali finiscono in una coda che l'app
invia con un proprio `uploadData`.

## Decisione (proposta)

1. **Self-hosted** sul VPS: container `powersync` nel compose di produzione, accanto a Postgres e
   Keycloak. Niente PowerSync Cloud: i dati dei tenant non devono transitare da terzi (ADR 0008, GDPR).
2. **Le scritture restano sulle nostre API.** `uploadData` chiama gli endpoint REST esistenti
   (`PUT/DELETE /{id}`), quindi validazione, permessi (`@PreAuthorize`), piano (`AbilitazioniService`),
   `created_by/updated_by` e audit non vengono aggirati. PowerSync serve solo a *leggere/replicare*.
3. **Isolamento tenant**: il servizio di replica legge fuori dalla RLS (ruolo di replica dedicato,
   solo `SELECT` + publication sulle tabelle sincronizzate). L'isolamento passa quindi dalle sync rules
   (`WHERE tenant_id = token_parameters.tenant_id`), con il `tenant_id` dal JWT validato via JWKS.
   Serve un test che provi «un tenant non vede i dati di un altro» anche per lo stream PowerSync.
   Richiede un'eccezione motivata alla regola «nessuna connessione fuori RLS».
4. **Migrazione graduale**: PowerSync convive con Dexie/outbox. Si migra un'entità per volta
   (prima un'entità semplice); Dexie e `GET /api/sync/changes` si tolgono solo a migrazione completata.
5. **Identità**: il token per PowerSync è lo stesso JWT OIDC (nessuna API specifica di Keycloak).

## Rischi da chiudere con lo spike

- **Licenza**: il servizio PowerSync è sotto licenza *source-available* (FSL), gli SDK sono Apache 2.0.
  Il prodotto è rivenduto: verificare che l'uso come componente di un prodotto commerciale sia
  consentito prima di adottarlo (regola sulle licenze, ADR 0006).
- **Tauri/Android**: non c'è un SDK nativo per Tauri; si userebbe l'SDK web (SQLite WASM) nella
  webview. Da provare su APK reale: persistenza, prestazioni, ritorno da background.
- **Privacy**: il database locale cambia (SQLite WASM al posto di IndexedDB): `DatiLocaliService.clear()`,
  cancellazione al logout e pagina `/privacy` vanno riviste.
- **Infrastruttura**: `wal_level=logical`, slot di replica, backup/ripristino (0.5), nuove variabili in
  `.env.example`/`compose.yml`/`docs/deploy-cloud.md`.
- **Conflitti**: PowerSync non li risolve da solo; resta valida la strategia 1.5 (`If-Match`/409).

## Alternativa: tenere il sync attuale

Copre già il requisito «offline e riallineamento al ritorno della rete». Costo: manutenzione per entità
e conflitti (1.5). È l'opzione di ripiego se lo spike mostra licenza o Tauri problematici.

## Conseguenze

Meno codice di sync per entità e letture locali SQL; in cambio un servizio in più da gestire, una
migrazione del database locale e una dipendenza esterna. Decisione definitiva dopo la 1.6.

## Esito

Il requisito (uso offline e riallineamento al ritorno della rete) è già coperto dal sync attuale. Si evita un servizio in più, la migrazione del database locale e la questione di licenza. Priorità: conflitti (1.5) e test end-to-end offline→online (5.11).
