# ADR 0056 — Dati dell'azienda modificabili dalla Proprietà, con avviso alla console

- **Stato**: accettata (voce 1.15 della roadmap)
- **Numero**: era 0045, doppio con l'ADR 0045 sull'email come nome di accesso; rinumerata l'11/12/2026 (nessun'altra modifica al testo).
- **Data**: 2026-12-10

## Contesto
L'anagrafica fiscale e di contatto (`tenant_profiles`) la inserisce la console di piattaforma ed era invisibile alle
aziende (V2). Il ruolo Proprietà deve vederla e correggerla da solo, senza nuovo menu: dal nome dell'azienda nella barra
in alto. La console deve accorgersene subito.

## Decisione
1. **Permesso nuovo `company:manage`** (catalogo, livello gestione): al ruolo di sistema (ha tutto il catalogo) e al
   modello Proprietà (versione 2; la riconciliazione dei modelli lo propone alle aziende esistenti).
2. **RLS (V20)**: su `tenant_profiles` due policy per il tenant, `SELECT` e `UPDATE` solo sulla propria riga; niente
   `INSERT`/`DELETE`. Referenti ed eliminazioni restano solo della piattaforma. Nessun `ContestoWorker` dalle richieste
   dell'azienda.
3. **API** `GET/PUT /api/company/profile` (`@PreAuthorize('company:manage')`) con le stesse validazioni della console. La
   ragione sociale è in sola lettura. Partita IVA di un'altra azienda → 409 (la RLS nasconde le altre righe: lo segnala
   l'indice univoco).
4. **Avvisi**: tabella `platform_notifications` (V20), policy `platform_admin` e una sola policy `INSERT` per il tenant
   (`tenant_id = current_tenant_id()`). Ogni modifica effettiva scrive un avviso con i campi cambiati (prima → dopo); una
   modifica identica non scrive nulla. Diversamente da `platform_audit` restano i valori, che la console già vede.
5. **Console**: `GET /api/platform/notifications` (ultime 50 e non lette), `POST …/{id}/read` e `…/read-all`. La campanella
   interroga ogni 15 secondi, annuncia con una snackbar l'avviso nuovo e lo mostra con il vecchio valore barrato e il nuovo
   evidenziato; aprirlo porta alla scheda dell'azienda.
6. **Frontend**: scrittura online diretta (come la gestione utenti), non dall'outbox: non è un'entità sincronizzata e
   l'avviso deve partire subito.

7. **Loghi (voce 1.15b, V40)**: dal popup la Proprietà carica un logo verticale e uno orizzontale (PNG, JPEG o WebP,
   massimo 2 MB; niente SVG, che aperto da solo può eseguire script). Il browser chiede
   `POST /api/company/profile/logos/{vertical|horizontal}/upload-url`, carica il file sull'archivio S3 degli allegati
   con l'URL firmato (i byte non passano dall'API, [ADR 0016](0016-archivio-allegati.md)) e conferma la chiave con
   `PUT …/logos/{tipo}`; `DELETE …/logos/{tipo}` lo toglie. Chiave `<tenant>/azienda/logo-<tipo>/<uuid>`, verificata
   alla conferma; le chiavi stanno in `tenant_profiles` (`logo_vertical_key`, `logo_horizontal_key`) e il `GET` restituisce
   URL firmati di scarico. Ogni cambio avvisa la console (`logoVertical`, `logoHorizontal`). I file sostituiti restano
   nell'archivio come gli allegati cancellati; l'eliminazione definitiva dell'azienda li toglie con il prefisso del tenant.

## Conseguenze
- Un'azienda con Proprietà v1 ottiene il permesso solo dopo la riconciliazione dei modelli dalla console.
- Per un avviso davvero push (SSE/WebSocket) cambia solo il trasporto: la tabella resta.
