# Modulo Dashboard clienti (console di piattaforma)

> Stato: confermato dal titolare; fatto in due consegne (vedi «Consegna a fasi»). Voce **1.4** di [roadmap.md](../roadmap.md).
> Riguarda solo la console `/console` (ADR 0010): le aziende clienti **non la vedono mai**.

**Scopo.** I due amministratori della piattaforma monitorano in una pagina sola clienti, ricavi,
costi e margine dell'attività, per decidere e per accorgersi in tempo di scadenze e ritardi.

## Dove stanno i dati
- **Sola lettura** sopra i moduli esistenti: anagrafica azienda (`tenants`, `licenses.max_users`,
  utenti usati), [contratto](contratto.md) (scadenze), condizioni economiche (prezzi, quota mensile,
  pagamenti: modulo in definizione, ne fissa i nomi di tabelle e campi).
- **Costi dell'attività:** in questo modulo, inseriti **a mano** (nuova tabella `platform_costs`).
- **Aggregazioni** calcolate con interrogazioni sulla RLS riservata alla piattaforma
  (`app.worker = 'platform-admin'`), mai con un accesso che aggira la RLS. Calcolo al volo o tabelle
  riepilogative: **al volo** (decisione del titolare): query aggregate a ogni apertura, niente
  tabelle da tenere allineate. Se i volumi crescessero si valuta in un ADR.
- **Nessun dato di dominio delle aziende** (regola della console).

## Entità e campi (proposta)
- **Voce di costo** (`platform_costs`): `id` (UUID v7), `incurred_on` (data), `amount_eur`
  (importo, NUMERIC(12,2), maggiore di zero), `category` (testo libero, al più 60 caratteri; la pagina suggerisce server, servizi, AI, altro), `description` (al più 500 caratteri),
  `tenant_id` (facoltativo: vuoto = costo generale, altrimenti attribuito a quell'azienda; chiave
  esterna solo verso `tenants`), `created_at`, `created_by`, `updated_at`, `updated_by`.
  RLS solo per la piattaforma, nessuna policy per le aziende.
- Eliminando definitivamente un'azienda, i suoi costi non si cancellano: `tenant_id` torna vuoto (`ON DELETE SET NULL`)
  e diventano costi generali, così i totali storici non cambiano.
- Limite noto: i clienti «persi» si ricavano da `tenant.archive` in `platform_audit`, che si cancella con l'azienda
  (`ON DELETE CASCADE`): dopo l'eliminazione definitiva quel cliente non conta più tra i persi del suo periodo.
- Anno accettato dall'API: 2000-2100 (come la pagina), altrimenti 400.
- Nessuna altra tabella nella prima versione.
- `platform_audit.tenant_id` diventa facoltativo (migrazione `V4`), per registrare costi generali ed esportazioni.

## Indicatori (decisione del titolare)
- **Clienti e utenti:** clienti attivi / sospesi / archiviati, nuovi e persi nel periodo, utenti usati
  contro acquistati.
- **Ricavi:** entrate ricorrenti mensili (somma delle quote dei clienti attivi), ricavi attesi e
  incassati nel periodo.
- **Costi e margine:** costi del periodo (generali e attribuiti), margine = ricavi incassati meno costi.
- **Da tenere d'occhio** (elenchi con soglia fissa, nessuna email né notifica): contratti in
  scadenza (30/60/90 giorni), pagamenti in ritardo, licenze in scadenza.
  *Non richiesto:* utenti vicini al limite.

## Periodo e confronti
Selettore mese / trimestre / anno; ogni indicatore si confronta con lo **stesso periodo dell'anno
prima** (variazione assoluta e percentuale; «n.d.» se l'anno prima non c'è).

## Vista per cliente e totale
La dashboard ha due viste: il **totale** (indicatori sopra) e la **tabella per cliente**: quota
mensile, incassato, in ritardo, costi attribuiti, margine, utenti usati / acquistati, scadenza del
contratto e della licenza; un clic apre la scheda azienda. I **costi generali** (senza azienda) si
mostrano solo nel totale e non entrano nel margine del singolo cliente.

## Esportazione
**CSV** della tabella per cliente e dell'elenco costi del periodo (`text/csv`, UTF-8 con BOM per
Excel, separatore `;`). Nessun PDF per ora: nessuna dipendenza nuova (ADR 0015 resta per i
documenti del verticale). L'esportazione scrive in `platform_audit` (chi, quando, periodo; mai i dati).

## Consegna a fasi
**Prima consegna, nel codice** (pacchetto `dashboard/`, `V4`): costi a mano, clienti per stato (solo aziende
clienti, non il demo), nuovi e persi (da `tenant.archive` in `platform_audit`), utenti usati e acquistati (dei
clienti attivi; «usati» = -1 se il provider di identità non risponde), licenze in scadenza entro 90 giorni,
tabella per cliente (stato, utenti, scadenza licenza, costi attribuiti; esclusi gli archiviati), CSV.
**Seconda consegna, nel codice** (dopo le voci 1.3 e 1.5): la dashboard legge `tenant_payment_dues`,
`tenant_payment_receipts` e `tenant_contracts` (stesso worker `platform-admin`, tramite `EconomiaService`).
- *Entrate ricorrenti mensili*: somma delle quote di oggi dei clienti attivi (condizione in vigore × utenti della
  licenza × (1 − sconto), 0 nei mesi gratuiti: stessa formula delle scadenze generate).
- *Ricavi attesi*: importi netti delle scadenze non annullate, per mese di competenza. *Incassato*: incassi del
  periodo per data di incasso, netti (IVA scorporata con l'aliquota della scadenza; gli storni sottraggono).
- *Margine* = incassato netto − costi del periodo; per cliente, incassato − costi attribuiti.
- *Pagamenti in ritardo*: residuo lordo a oggi delle scadenze scadute, con la data della più vecchia (come la
  pagina Pagamenti); restano anche le aziende eliminate (nome dai dati conservati), mai i tenant demo.
- *Contratti in scadenza*: data di fine tra oggi e 90 giorni, con la fascia 30/60/90 nella pagina; nella tabella
  per cliente la fine del contratto più recente (per data di firma).
- Grafico per mese: incassato e costi affiancati; CSV dei clienti con le nuove colonne.

## Ruoli e permessi
Tutte le operazioni richiedono `platform:admin` (ruolo `platform-admin`, OTP obbligatoria). Nessun
permesso nuovo, nessuna funzionalità di piano. Un token di un dipendente verso `/api/platform/**`
è rifiutato (401 senza token, 403 con il token di un'azienda). Ogni modifica di una voce di costo scrive in `platform_audit` (mai password).

## Schermate (proposta)
- **Dashboard** (voce di menu della console): selettore di periodo, indicatori con confronto
  sull'anno prima, elenchi «da tenere d'occhio», pochi grafici SVG/CSS semplici (ricavi e costi per
  mese, andamento dei clienti), tabella per cliente, pulsante *Esporta CSV*.
- **Costi**: elenco paginato (ADR 0014; 50 voci per pagina se non indicato, al più 200) con filtri per periodo, categoria, azienda e testo libero; modulo di
  inserimento e modifica. Voci **singole** (nessuna voce ricorrente per ora).
- Interfaccia solo con componenti Angular Material e `var(--mat-sys-…)`. **Nessuna libreria di
  grafici** (decisione del titolare): grafici in SVG/CSS semplici, colori solo dalle variabili.

## Offline
Nessuno: la console lavora solo online (`ConsoleApiService`).

## Fuori scopo (per ora)
Monitoraggio tecnico (stato dei servizi, metriche di `/actuator/prometheus`, ADR 0022): sarà un
modulo a parte. Costi ricorrenti. Soglie configurabili, email e notifiche di avviso. Esportazione PDF. Lettura automatica del costo stimato dell'assistente AI per azienda da `ai_usage`
(possibile evoluzione). Fatturazione e fatture elettroniche. Dati visibili alle aziende.

## Note e dipendenze
Dipende da 1.2 (anagrafica), 1.3 (contratto) e 1.5 (prezzi e pagamenti): ricavi e ritardi non
si calcolano finché la dashboard non legge i dati di 1.5a. Dati economici riservati: voce 🔐,
`/security-review`.

## Fatto quando
Migrazione con RLS riservata alla piattaforma, backend con test di integrazione (un'azienda non legge
`platform_costs` e riceve 401/403 sugli endpoint, `DELETE` ripetuto idempotente, aggregati corretti
su dati di prova), schermate della console, voci in `docs/console-piattaforma.md` e
`docs/database.md`, ADR se serve una libreria di grafici o tabelle riepilogative.
