# ADR 0045 — Dati dell'azienda modificabili dalla Proprietà, con avviso alla console

- **Stato**: accettata (voce 1.15 della roadmap)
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
   La stessa modifica scrive anche una voce nel registro delle operazioni (`platform_audit`, azione
   `profile.update-by-owner`, V21: il tenant può solo inserire quell'azione) con i valori prima e dopo, mostrata nella scheda
   azienda, scheda «Registro».
5. **Console**: `GET /api/platform/notifications` (ultime 50 e non lette), `POST …/{id}/read` e `…/read-all`. La campanella
   interroga ogni 15 secondi, annuncia con una snackbar l'avviso nuovo e lo mostra con il vecchio valore barrato e il nuovo
   evidenziato; aprirlo porta alla scheda dell'azienda.
6. **Frontend**: scrittura online diretta (come la gestione utenti), non dall'outbox: non è un'entità sincronizzata e
   l'avviso deve partire subito.

## Conseguenze
- Un'azienda con Proprietà v1 ottiene il permesso solo dopo la riconciliazione dei modelli dalla console.
- Per un avviso davvero push (SSE/WebSocket) cambia solo il trasporto: la tabella resta.
