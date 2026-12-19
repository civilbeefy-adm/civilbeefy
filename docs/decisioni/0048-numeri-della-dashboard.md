# ADR 0048 — Numeri della Dashboard da query di sola lettura

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.8d e frontend di 1.8b della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-11

## Contesto
I blocchi della Dashboard (ADR 0040) erano segnaposto. La [scheda Dashboard](../moduli/dashboard.md), confermata da
Alex (D1–D8), chiede numeri veri dai moduli già fatti: ore, rapportini, compiti, DDT, attrezzature, cantieri. I numeri
sono aggregati che attraversano più moduli; i costi e gli importi sono dati economici riservati alla direzione.

## Decisione
1. **Pacchetto `cruscotto/`** al livello **orchestrazione** (come `preferenzedashboard/`), in sola lettura e senza
   tabelle. Il nome `dashboard/` è già della console di piattaforma.
2. **Query SQL proprie** (`NamedParameterJdbcTemplate`) sulle tabelle dei moduli, non chiamate ai loro servizi: i
   servizi restituiscono elenchi completi pensati per le pagine, mentre qui servono conteggi e somme; e il modulo non
   aggiunge dipendenze tra pacchetti (`ArchitetturaModulareTest` resta verde). Il prezzo: se un modulo cambia il
   significato di una colonna, va aggiornata anche la query qui (i test del cruscotto lo segnalano).
3. **Un endpoint per blocco** (`GET /api/dashboard/today`, `/daily-reports-today`, `/attendance`, `/deadlines`,
   `/equipment-reports`, `/sites-status`, `/numbers`, `/operating-costs`) con il permesso del blocco
   (`@PreAuthorize`). «Operativa di oggi» è per tutti ma ogni conteggio c'è solo con il permesso della pagina che lo
   risolve. **Importi e costi** solo con `home-numeri:view` e `home-costi:view`; il semaforo dà il livello (con testo)
   a chi vede l'elenco cantieri e lo scostamento dei costi solo con `home-costi:view`.
4. **Ambito**: ogni query filtra per `tenant_id` (oltre alla RLS) e per i cantieri visibili all'utente
   (`AmbitiDati`, tipo `cantiere`): con ruoli «assegnati» solo quelli di cui è responsabile.
5. **Niente numeri inventati**: le categorie dei moduli non ancora fatti (mezzi di proprietà, costi vari, SAL dei
   subappaltatori, fatturato della contabilità attiva) sono «in arrivo». Fino alla Contabilità 1.17a il semaforo usa
   il costo a mano della scheda cantiere (`costSource: manual`); fino alla 1.17c il fatturato è il campo a mano
   (`invoicedSource: manual`). I costi operativi: ore × costo orario della persona, carichi dei DDT al prezzo della
   bolla (o del listino materiali), noleggi maturati come nella pagina Noleggi, acquisti di attrezzature.
6. **Offline**: il client salva l'ultima risposta di ogni blocco in Dexie (`dashboard_views`, nuova `version()`) e la
   mostra con l'ora in cui era arrivata. La disposizione dei blocchi (1.8b) sta in `dashboard_preferences` e va al
   server solo dalla outbox.

## Aggiornamento del 19/12/2026 (voce 1.8e)
Il fatturato e gli incassi dei Numeri restano una query propria su `active_documents` (fatture emesse). Il semaforo,
invece, chiede il totale a `CostiIndustrialiService` della Contabilità per ogni cantiere (al massimo 100): eccezione
al punto 2, perché i costi industriali sommano cinque fonti con regole proprie (ditte pagate a SAL escluse dalle ore,
noleggi a giorni lavorativi, ore dei mezzi confermate, costi a mano) e una seconda copia in SQL divergerebbe dalla
pagina della Contabilità. La dipendenza va dall'orchestrazione al dominio, quindi resta nel verso ammesso. Un
cantiere senza costi o fatture registrate usa ancora il valore a mano della scheda: `costSource` e `invoicedSource`
valgono `mixed` quando l'elenco contiene cantieri delle due specie.

## Conseguenze
- Nessuna migrazione. Le pagine dei moduli restano la fonte di dettaglio: ogni riga della Dashboard porta lì.
- Con la Contabilità (1.17a, 1.17c) cambiano solo le query del semaforo, dei Numeri e dei costi operativi, e i campi
  `costSource` / `invoicedSource` diventano `industrial` / `accounting`.
- Con il modello standard il Manager e il capocantiere hanno ambito «tutti»: per mostrare a ciascuno solo i propri
  cantieri (D4 della scheda) l'azienda imposta il loro ruolo su «assegnati» dalla pagina Ruoli.
