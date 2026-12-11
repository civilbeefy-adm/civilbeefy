# Modulo Attrezzature

> Stato: **confermata da Alex** ([ADR 0046](../decisioni/0046-attrezzature-e-materiale-usato.md)); da rivedere con Jorge (scritta da Alex con Claude). Voce **1.16** di
> [roadmap.md](../roadmap.md), divisa in parti: **1.16a** parco di proprietà, inventario di cantiere, noleggi e
> acquisti; **1.16b** segnalazioni, manutenzioni e interventi con notifiche; poi 1.16c ore attrezzature, 1.16d
> registro gasolio, 1.16e import da Excel e fatture di manutenzione (con Fornitori). Fonte: Beta di Alex (modulo
> `att`) e il suo documento di specifica (`Jorge.md`, §5.5, §8, regole 3 e 4).

**Scopo.** L'impresa tiene in un solo elenco tutte le attrezzature e i mezzi: quelli di proprietà (il «parco»),
quelli a noleggio e quelli comprati per un cantiere. Ogni cantiere vede cosa ha in carico; il capocantiere carica e
rilascia i mezzi del parco, registra noleggi e acquisti, e riceve le segnalazioni di guasti e manutenzioni dagli
operai, che chiude con l'esito dell'intervento. Tutto funziona anche senza rete.

## Entità e campi
Tabella `equipment` (**V21**, RLS, colonne di sincronizzazione): `name`, `category` (testo libero, la tendina propone
quelle già usate), `origin` (`owned` proprietà / `rented` noleggio / `purchased` acquisto per un cantiere),
`detailed` (attrezzatura «importante» con scheda completa; altrimenti riga semplice a quantità), `serial` (targa o
matricola), `brand_model`, `quantity` (≥ 1; le righe con scheda hanno quantità 1), `hourly_cost` (servirà alle ore
1.16c), `condition` (`ok` / `fault` guasto / `maintenance` in manutenzione), scadenze `inspection_due` (revisione),
`insurance_due`, `maintenance_due`; per noleggio: `supplier`, `rental_from`, `rental_to` (scadenza), `rental_rate`,
`rental_rate_unit` (`day` / `month`), `returned_on`; per acquisto: `supplier`, `purchase_date`, `purchase_price`;
vendita: `sold_on`, `sale_price`, `sale_note`; `site_id` (cantiere del noleggio o dell'acquisto), `notes`.

Tabella `equipment_assignments` (**V21**): quanto di un'attrezzatura **di proprietà** sta su ogni cantiere
(`equipment_id`, `site_id`, `quantity`, unica per attrezzatura e cantiere). La somma non supera `quantity`: una
quantità caricata su un cantiere non è disponibile per gli altri (es. 25 puntelli qui, 15 altrove). Un mezzo con
scheda sta su un solo cantiere alla volta.

Tabella `equipment_reports` (**V22**, segnalazioni): `equipment_id`, `site_id`, `kind` (`fault` guasto /
`maintenance` manutenzione da fare / `request` intervento da richiedere), `description`, foto (allegati,
`entityType = equipment_reports`), `status` (`open` / `taken` presa in carico / `closed`), `reported_by`,
`taken_by`, `closed_by`, `closed_at`, `outcome` (esito), `cost`, `condition_after`. Aprire una segnalazione di
guasto mette il mezzo in `fault`; chiuderla registra l'intervento nella storia del mezzo e ne aggiorna lo stato.

## Ruoli e permessi
Nessun permesso nuovo: le voci esistono già in `VociMenu` (`attrezzature-parco`, `-inventario`, `-noleggi`,
`-segnalazioni`, più `-ore` e `-gasolio` per le voci successive).
- **Parco di proprietà**: lo modifica solo chi ha `attrezzature-parco:edit` (modelli Manager e Proprietà).
- **Inventario di cantiere**: carica e rilascia dal parco (`attrezzature-inventario:edit`, Capocantiere e superiori),
  ambito «assegnati» come per i cantieri.
- **Noleggi e acquisti**: registra, prolunga, restituisce (`attrezzature-noleggi:edit`). I **costi** (tariffa,
  prezzo, costo orario) li vede chi ha `attrezzature-noleggi:view` (Proprietà, Manager, Amministrativo,
  Capocantiere); Operaio e Caposquadra no.
- **Segnalazioni**: chi ha `attrezzature-segnalazioni:edit` le prende in carico e le chiude. Operaio e Caposquadra
  possono **aprirle** dal telefono: nuova versione dei loro modelli di ruolo con `attrezzature-segnalazioni:view`
  (nel codice non c'è un endpoint separato: `PUT /api/equipment-reports/{id}` è aperto a chi ha `:view`, che può
  aprire e correggere la propria segnalazione finché è aperta; presa in carico e chiusura solo con `:edit`).

## Schermate
- **Parco di proprietà** (PC): filtri Tutte / Disponibili / In questo cantiere / In altri cantieri / Con scadenze /
  Guaste, ricerca, categorie; scheda del mezzo con scadenze, dove si trova, storia degli interventi; «Aggiungi»,
  «Carica su un cantiere» con quantità, «Rilascia», «Segna come venduta», «Togli dall'inventario».
- **Inventario di cantiere** (PC e telefono): cosa c'è sul cantiere scelto, di proprietà, a noleggio e acquistato.
- **Noleggi e acquisti**: date, fornitore, scadenza con etichetta «Scade tra N giorni» / «Scaduto», «Prolunga»,
  «Segna come restituita».
- **Segnalazioni**: «Da gestire» / «Chiuse»; sul telefono «Segnala un problema» con foto; «Prendi in carico»,
  «Chiudi con intervento» (esito, costo, stato del mezzo).

## Offline
Tabelle Dexie `equipment` (con i carichi sui cantieri dentro a ogni riga, `assignments`) e `equipment_reports`
(`version(10)`, cancellate all'uscita con tutte le altre); non c'è una tabella locale `equipment_assignments`: il
carico è una scrittura in outbox su `/api/equipment-assignments` (solo `PUT`, quantità 0 = rilascia). Le scritture
passano dalla outbox con `PUT`/`DELETE` idempotenti su attrezzature e segnalazioni. La regola «non oltre la quantità» la ricontrolla il server:
se due cantieri caricano offline lo stesso mezzo, il secondo invio è rifiutato e compare tra i conflitti.

## Domande aperte (con la scelta fatta in attesa di risposta)
Risposte di Alex del 10/12/2026:
1. Parco modificato solo da Manager e Proprietà; il capocantiere carica e rilascia sul suo cantiere. **Sì.**
2. Quantità divisibili tra cantieri; un mezzo con scheda su un solo cantiere. **Sì.**
3. Scadenze: revisione, assicurazione, prossima manutenzione (date). **Sì.**
4. Noleggio con tariffa al giorno o al mese, fine noleggio, «Prolunga», «Restituito». **Sì.**
5. Costi visibili a Proprietà, Manager, Amministrativo **e anche al Capocantiere**.
6. Scadenze come etichetta nelle pagine; notifiche automatiche più avanti. **Sì.**
7. Operaio e Caposquadra aprono segnalazioni dal telefono con foto. **Sì.**
8. Notifica al responsabile del cantiere e ai capocantiere del cantiere. **Sì.**
9. Prendono in carico e chiudono con esito e costo il capocantiere **e il Manager**; aperta = mezzo guasto.
10. Venduto o eliminato resta nello storico. **Sì.**
11. Materiale: solo ciò che c'è nella Beta → materiale usato e giacenza (1.14c); niente magazzino centrale.
12. Materiale usato da operaio e caposquadra con voce WBS; correggono capocantiere **e Manager**.

## Fuori scopo (per ora)
Ore attrezzature e costo nei rapportini (1.16c), registro gasolio (1.16d), import da Excel e fatture di manutenzione
lette con IA (1.16e, con Fornitori), avvisi di scadenza via email.

## Fatto quando
1.16a: migrazione V21 con RLS, test (isolamento tra aziende, `DELETE` ripetuto, quantità non superata, cantiere
della stessa azienda, costi nascosti a chi non li vede), pagine con Dexie e outbox, schermate PC e telefono.
1.16b: migrazione V22, test (chi apre e chi chiude, stato del mezzo, notifiche), pagine, schermate.
