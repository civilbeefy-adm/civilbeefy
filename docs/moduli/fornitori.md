# Modulo Fornitori

> Stato: **scelte confermate da Alex il 18/12/2026** (decisioni in fondo); dettagli tecnici da rivedere con Jorge.
> **1.18a costruita** (elenco unico, ricerca, scheda a mano, controllo P.IVA, export); **1.18a2 costruita** (riquadro
> «Compila in automatico» con `POST /api/suppliers/read`, che risponde con i dati letti senza salvarli; documenti della
> scheda come allegati con `entityType = suppliers`, permessi dell'Indagine di mercato, solo per schede già salvate);
> **1.16e costruita**; **1.18b costruita** (richieste di offerta, offerte con prezzo per riga, ordine, messaggi,
> documenti e notifiche, V49). Resta **1.18c**: prezzo dell'ordine usato alla conferma dei DDT e «Segna come arrivato»
> proposto dal DDT.
> Voce **1.18** di [roadmap.md](../roadmap.md), con la **1.16e** (fatture di manutenzione dei mezzi). Parti, in
> quest'ordine (decisione 8): **1.18a** elenco unico delle aziende (Indagine di mercato) con lettura dei documenti;
> **1.16e** fatture di manutenzione; **1.18b** richieste di offerta con ordine per materiale. Fonte: Beta di
> Alex (sezione «fornitori», riga ~1800, e fatture di manutenzione, riga ~5600), riassunta in
> [prototipo-beta-inventario.md](../riferimenti/prototipo-beta-inventario.md).

**Scopo.** L'impresa ha un solo elenco di tutte le aziende con cui lavora (fornitori, noleggiatori, subappaltatori,
cottimisti, professionisti) e lo usa per trovare a chi chiedere un prezzo. Il capocantiere segue a che punto
è ogni richiesta, dalla richiesta fino all'arrivo in cantiere.
Il capocantiere chiede all'ufficio quello che gli serve; il prezzo ordinato diventa il costo dei materiali nei
DDT. L'amministrazione carica le fatture di manutenzione dei mezzi, che finiscono nella scheda del mezzo.

## Entità e campi

**1.18a — `suppliers`** (RLS, colonne di sincronizzazione): `name` (ragione sociale), `category` (una tra
`materials` fornitura materiali, `rentals` noleggi, `subcontract` subappalto, `piecework` cottimo, `services` servizi,
`professionals` professionisti, `other` altro), `vat_number` (11 cifre, controllo della cifra di controllo come nella
Beta: avviso, non blocco), `address`, `city`, `keywords` (cosa fa o vende, serve alla ricerca), `contact_name`,
`phone`, `email`, `pec`, `website`, `rating` (0–5, «come ci siamo trovati»), `notes`, `active`.
Unicità per azienda: nome normalizzato e partita IVA (indici parziali sulle righe attive). Documenti della scheda
(visura, fattura, biglietto da visita) come **allegati** sul modello di Materiali 1.14.

**Elenco unico (calcolato, non salvato).** Come nella Beta, l'Indagine di mercato mostra le aziende scritte a mano
**più** quelle che compaiono già negli altri moduli, abbinate per nome normalizzato: fornitori di materiali e DDT,
noleggi e acquisti di Attrezzature, carichi di gasolio, ditte di subappalto e cottimo di Maestranze, ditte dei SAL di
Contabilità, fornitori delle fatture di manutenzione e degli ordini. Per ognuna: «Già usata per» (materiali, mezzi,
qualifiche) e «Trovata in» (moduli). Un'azienda trovata solo negli altri moduli ha «Scheda da completare»: completarla
crea la riga in `suppliers`. Gli altri moduli continuano a salvare il nome come testo: il collegamento con un
identificativo è fuori scopo (vedi sotto).

**Lettura con IA dei documenti** (modulo `ia/`, con ripiego manuale): da visura camerale, fattura (anche XML
elettronica: l'azienda è chi **emette** la fattura), biglietto da visita o testo copiato da internet, l'IA compila i
campi vuoti (evidenziati) e segnala quelli già scritti con un valore diverso («Usa i dati letti» / «Tieni quelli
scritti»). Non salva niente da sola: salva la persona.

**1.18b — `quote_requests`** (richieste di offerta, RLS, sincronizzazione): `site_id`, `code` (codice leggibile, es.
`RDO-2612-K7QM`, unico per azienda), `description` (cosa serve), `category` (come sopra), `quantity`, `unit`,
`needed_by` (serve in cantiere entro), `urgency` (`normal` / `urgent`), `notes`, `suggested_supplier` (testo),
`chosen_supplier_id` (facoltativo, per abbinare l'ordine ai DDT),
`status`, `rejection_reason`, `chosen_offer_id`, `ordered_on`, `arrived_on`, `requested_by`.

Stati (sei passi più due uscite, come nella Beta): `sent` inviata → `taken` presa in carico → `requested` offerte
chieste → `received` offerte ricevute → `ordered` ordinato → `arrived` arrivato in cantiere; `rejected` respinta (con
motivo, dall'ufficio) e `cancelled` annullata (dal richiedente, solo finché è `sent`). Una richiesta respinta o
annullata si può riaprire: torna al passo in cui era. **In ritardo**: `needed_by` passata e non ancora ordinata.

- `quote_request_suppliers`: aziende interpellate (`request_id`, `supplier_name`, `supplier_id` facoltativo). Nella
  scelta, in alto le aziende «Adatte» (stessa categoria e parole della richiesta), come nella Beta.
- `quote_request_lines` (decisione 6): le righe della richiesta, ognuna con `material_id` dall'Elenco materiali (o
  descrizione libera per noleggi, servizi, subappalti), `quantity`, `unit`. Una richiesta semplice ha una riga sola.
- `quote_offers`: `request_id`, `supplier_name`, `amount` totale (IVA esclusa), `delivery_date`, `notes`, e
  `quote_offer_lines` con il **prezzo unitario** di ogni riga (il totale si calcola dalle righe quando ci sono).
  Ordinate dalla più bassa; «Scegli e ordina» porta la richiesta a `ordered` con fornitore e consegna prevista.
- **Prezzo che passa ai DDT** (decisione 6, completa la decisione 5-6 di [Materiali](materiali-ddt.md)): alla conferma
  di un DDT, per ogni riga con un materiale, il costo prende il prezzo unitario dell'**ordine più recente** dello
  stesso cantiere, stesso materiale e stesso fornitore (nome normalizzato) non ancora chiuso; se non c'è, si torna al
  prezzo della bolla e poi al costo della scheda materiale. Il DDT mostra da dove viene il prezzo («da ordine
  RDO-…»). Quando arriva il DDT, la richiesta propone «Segna come arrivato».
- `quote_request_events`: messaggi tra cantiere e ufficio e passaggi di stato (`kind` `message` / `status`, testo,
  autore, ora): è la storia della richiesta.
- Documenti della richiesta (computo, disegni, schede tecniche, foto; 10 MB a file) come allegati.

**Come è costruita la 1.18b (V49).** Righe, aziende interpellate e offerte (con i prezzi per riga) stanno in tre
colonne JSONB di `quote_requests` (`lines`, `suppliers`, `offers`), validate dall'API e scritte sempre insieme alla
richiesta, come le righe dei DDT e delle fatture di manutenzione: un solo `PUT /api/quote-requests/{id}` idempotente
porta la richiesta dalla coda offline, senza tabelle figlie. La storia è la tabella `quote_request_events` (messaggi con
`PUT /api/quote-request-events/{id}`, idempotente; i passaggi di stato li scrive solo l'API). Colonne in più rispetto
all'elenco sopra: `previous_status` (il passo a cui torna una richiesta riaperta), `chosen_supplier` (nome
dell'azienda ordinata, abbinata a `suppliers` per nome normalizzato in `chosen_supplier_id`) e `expected_delivery`
(consegna prevista, dall'offerta scelta; l'ufficio la può cambiare). Chi passa a quale stato
(`RichiestaOffertaService.ammesso`, ripetuto in `offerte.model.ts` per mostrare i pulsanti): il richiedente annulla
finché è `sent`, riapre la richiesta annullata, segna l'arrivo; l'ufficio si muove liberamente tra i passi prima
dell'ordine, ordina (serve l'offerta scelta), respinge (serve il motivo), riapre la respinta, annulla un ordine
(torna a `received`) o un arrivo segnato per sbaglio. Un passaggio non più ammesso risponde 422 e resta nella coda
dell'autore con l'errore. Il richiedente corregge la richiesta solo finché è `sent`; l'ufficio sempre, tranne se
annullata. Solo l'ufficio cancella (`DELETE`); il capocantiere annulla. La pagina parte dal cantiere corrente per il
capocantiere e da tutti i cantieri per l'ufficio, con la scelta tra i due. L'azienda ordinata entra nell'elenco unico
dell'Indagine di mercato con «Trovata in: Richieste di offerta»; dall'Indagine, «Chiedi un'offerta» apre una richiesta
con l'azienda suggerita.

**1.16e — `equipment_maintenance_invoices`** (V46, costruita): `supplier_name`, `invoice_number`, `invoice_date`,
`notes` e le **righe** (`lines`, JSONB): una per mezzo, con `equipment_id`, `kind` (`ordinary` tagliando / `repair`
riparazione / `inspection` revisione o verifica / `tyres` pneumatici o cingoli / `other`), `description`,
`taxable_amount`, `report_id` (segnalazione chiusa dalla riga) e `next_maintenance_due` (decisione 9). Il totale è la
somma delle righe. La fattura (PDF o foto) resta allegata (`entityType = equipment_maintenance_invoices`); la
fattura elettronica XML si legge ma non si allega. Lettura con IA (`POST /api/equipment-maintenance-invoices/read`,
non salva niente): fornitore, numero, data e una riga per mezzo, con il mezzo cercato per targa o matricola, poi per
nome; se non si trova, la riga lo mostra «da abbinare» e lo sceglie la persona. Si sceglie qualunque mezzo del parco,
di proprietà o a noleggio (decisione 11). Una riga con la data aggiorna la «prossima manutenzione» del mezzo; una riga
collegata a una segnalazione aperta del mezzo la chiude con quel costo (decisione 12, `GET …/open-reports`). Ogni
riga compare nella scheda del suo mezzo, alla sezione «Manutenzioni» (`GET /api/equipment/{id}/maintenance`): con
l'importo solo per chi vede la voce Fatture manutenzioni, senza per gli altri (decisione 10). Il fornitore entra
nell'elenco unico con «Trovata in: Fatture manutenzioni».

## Ruoli e permessi

Decisioni 1–3. Voci di menu già presenti in `VociMenu`:

| Voce | Area | Chi la vede |
|------|------|-------------|
| Indagine di mercato (`fornitori-indagine`) | Coordinamento | Capocantiere, Manager, Amministrativo, Proprietà |
| Richieste di offerta (`fornitori-offerte`) | Cantiere | Capocantiere (**chiede**), Manager, Amministrativo, Proprietà (**lavorano**). Caposquadra e operaio non la vedono: nel modello di ruolo va tolta la consultazione che oggi danno a tutta l'area Cantiere |
| Fatture manutenzioni (`fornitori-fatture`) | Direzione | Manager, Amministrativo, Proprietà |

Permesso nuovo **`quote-requests:manage`** («ufficio approvvigionamenti»): prende in carico, sceglie le aziende,
registra le offerte, ordina, respinge. Lo hanno **Manager, Amministrativo e Proprietà** (decisione 1). Creare una
richiesta è `fornitori-offerte:edit`, che nei modelli di ruolo ha solo il capocantiere (decisione 2: Manager e
Proprietà hanno la voce in consultazione, più `quote-requests:manage`). Gli importi delle offerte li vede chi ha
`fornitori-offerte:edit` o `quote-requests:manage`; un ruolo personalizzato con la sola consultazione li vede vuoti. Solo il
**capocantiere** crea richieste, per i suoi cantieri (decisione 2), e ne vede tutto, **importi delle offerte
compresi** (decisione 3). «Arrivato in cantiere» lo segnano il capocantiere o l'ufficio. Gli importi delle fatture di manutenzione li vede solo chi vede la
voce Fatture manutenzioni.

## Schermate

- **Indagine di mercato**: ricerca per parole chiave (tutte le parole devono esserci: nome, attività, città, «già usata
  per»), filtro per categoria con i conteggi, scheda di ogni azienda con stelle, contatti, «Già usata per», «Trovata
  in»; azioni «Apri / Completa la scheda» e «Chiedi un'offerta» (apre una richiesta con l'azienda suggerita); «Aggiungi
  azienda», «Togli dall'elenco» (l'azienda resta se compare in altri moduli); export Excel.
- **Scheda azienda**: riquadro «Compila in automatico» (visura, fattura, biglietto, da internet con link a una ricerca e
  al Registro Imprese), campi, stelle, note, documenti allegati.
- **Richieste di offerta**: numeri in alto (nuove da prendere in carico / in attesa dell'ufficio, in lavorazione,
  ordinate da ricevere, in ritardo), filtro Aperte / Chiuse, schede in ordine (in ritardo, urgenti, data più vicina),
  barra dei sei passi, ultimo messaggio. Riga gialla per le richieste in ritardo.
- **Nuova richiesta**: cosa serve, quantità e unità, tipo, serve entro, urgenza, fornitore suggerito (dall'elenco o
  scritto), note per l'ufficio, documenti.
- **Dettaglio richiesta**: dati, azioni secondo il ruolo e lo stato, aziende interpellate (con «offerta arrivata»),
  tabella delle offerte, messaggi e passaggi, documenti, codice della richiesta con «Copia».
- **Fatture di manutenzione**: elenco con filtro per tipo di intervento, ricerca (fornitore, numero, mezzo,
  intervento) e imponibile delle fatture mostrate; «Carica fattura» con lettura automatica e righe per mezzo; nella
  scheda del mezzo la sezione «Manutenzioni» con le sue righe.

Notifiche (modulo `notifiche/`): all'ufficio per ogni richiesta nuova; al richiedente a ogni cambio di stato e a ogni
messaggio dell'ufficio; al cantiere quando la richiesta è ordinata (fornitore e consegna prevista).

## Offline

Senza rete si leggono elenco, richieste e fatture già scaricate; il capocantiere **crea** richieste e messaggi e segna
«arrivato in cantiere» (outbox, come gli altri moduli). Le azioni dell'ufficio passano anch'esse dall'outbox, ma il
server controlla che il passaggio di stato sia ammesso: se nel frattempo la richiesta è stata annullata, respinta o già
ordinata, il passaggio arrivato dopo viene scartato e l'autore riceve un avviso (stessa regola «vale il primo
arrivato» della decisione 23 di Attrezzature). La lettura con IA e l'export richiedono la rete.

## Fuori scopo (per ora)

- **Posta (Gmail)**: preparare la mail ai fornitori e registrare da sole le offerte che arrivano nella casella (Beta,
  [p]). Si riprende dopo, a parte, con una casella dell'azienda (decisione 7).
- Fatture di manutenzione nei costi di un cantiere: restano un costo dell'impresa, nella scheda del mezzo (decisione 5).
- Collegare con un identificativo le aziende degli altri moduli (oggi testo): si abbinano per nome.
- Abbinamento con fatture passive e SAL, magazzino centrale, albo fornitori con documenti in scadenza (DURC, ecc.).

## Note e dipendenze

Nome normalizzato (1.18a): minuscole, senza accenti né punteggiatura e senza forma societaria (`srl`, `spa`, `snc`, `f.lli`…):
«Rossi S.r.l.» e «ROSSI SRL» sono la stessa azienda. Regola in `NomiAziende` (backend) e `fornitori.regole.ts`
(frontend), da tenere uguali. Gli altri moduli letti oggi: Elenco materiali, DDT, Attrezzature (noleggi e acquisti),
Gasolio, Maestranze (subappalto e cottimo), SAL dei subappaltatori; le fatture di manutenzione e gli ordini si
aggiungono con 1.16e e 1.18b.
Un'azienda di un altro modulo entra nell'elenco solo per chi in quel modulo vede già il nome del fornitore (es. il
fornitore del gasolio a chi vede i prezzi del gasolio o i costi delle attrezzature; le ditte dei SAL a chi vede la
contabilità passiva): l'Indagine di mercato non scavalca le regole degli altri moduli.

Dipende da Cantieri, Allegati e IA (come Materiali 1.14), Attrezzature (scheda del mezzo, 1.16e), Notifiche. Legge i
nomi delle aziende da Materiali, Attrezzature, Maestranze e Contabilità. Dati riservati: importi delle offerte e delle
fatture, contatti delle aziende (dati di persone fisiche per le ditte individuali e i referenti) → `/security-review`
(voce 🔐). La Beta salvava gli allegati nel database: qui vanno nell'archivio degli allegati.

## Fatto quando

Per ogni parte: migrazione con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, passaggi di stato
ammessi e scartati, importi nascosti a chi non ha `quote-requests:manage`), frontend, Dexie, permessi nei modelli di
ruolo, documentazione. 1.18a: elenco unico con le aziende degli altri moduli, ricerca, scheda con lettura IA e ripiego
manuale. 1.16e: fattura letta con IA e visibile nella scheda del mezzo. 1.18b: richiesta del capocantiere senza rete,
sei passi, offerte con prezzo per riga, ordine, notifiche, prezzo dell'ordine usato alla conferma del DDT (test sul
costo della riga). Se 1.18b non sta in una sessione, si divide: richieste e offerte, poi prezzo ai DDT.

## Decisioni di Alex (18/12/2026)

1. **Ufficio approvvigionamenti** (`quote-requests:manage`): Manager, Amministrativo e Proprietà, come il codice della
   Beta. L'azienda può cambiarlo dalla pagina Ruoli.
2. **Richieste di offerta**: le fa **solo il capocantiere** (nella Beta anche operai e capisquadra).
3. **Il capocantiere vede gli importi** delle offerte (nella Beta no).
4. **Elenco unico**: le aziende degli altri moduli entrano da sole, abbinate per nome, con «Scheda da completare».
5. **Fatture di manutenzione**: solo nella scheda del mezzo, come costo dell'impresa e non di un cantiere.
6. **Prezzo dell'ordine subito**: l'ordine è diviso per materiale e il suo prezzo unitario è quello che conta nei DDT.
7. **Posta**: la lettura automatica delle offerte dalle mail si fa dopo, a parte.
8. **Ordine delle parti**: 1.18a elenco, poi 1.16e fatture di manutenzione, poi 1.18b richieste di offerta.

Decisioni di Alex sulla 1.16e (18/12/2026):

9. **Righe per mezzo**: una fattura ha una riga per mezzo (mezzo, tipo, descrizione, imponibile); ogni mezzo vede la
   sua parte.
10. **Interventi senza importi**: la sezione «Manutenzioni» della scheda del mezzo la vede anche chi non ha la voce
    Fatture manutenzioni, ma senza importi (data, officina, cosa è stato fatto).
11. **Proprietà e noleggio**: si sceglie qualunque mezzo del parco, di proprietà o a noleggio.
12. **Collegamento facoltativo**: una riga può chiudere una segnalazione aperta del mezzo (1.16b), con quel costo.
