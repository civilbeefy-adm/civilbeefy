# Modulo Contabilità

> Stato: **confermata da Alex** l'11/12/2026 («ok a tutto» alle domande C1–C12 in fondo, risposte proposte
> accettate); da rivedere con Jorge. **1.17a e 1.17b fatte** ([ADR 0049](../decisioni/0049-contabilita-costi-industriali-e-sal-subappaltatori.md)), **1.17c e 1.17d fatte** ([ADR 0050](../decisioni/0050-contabilita-attiva-e-situazione-cantiere.md)).
> Voce **1.17** di [roadmap.md](../roadmap.md), divisa in quattro parti, una PR ciascuna: **1.17a** costi industriali,
> **1.17b** contabilità passiva (SAL dei subappaltatori), **1.17c** contabilità attiva (SAL, fatture, liste in
> economia, riserve, accordi bonari), **1.17d** situazione cantiere «a tutto il…»; dopo, **1.17e** lettura con IA dei
> documenti contabili. Fonte: Beta di Alex (modulo `con`, schede `kind`, `kpas`, `katt`, `ksit`), Jorge.md §5.9, §8
> regole 8–11, §15.2 righe 5, 6, 10, 11, 18, 20–26, §15.3, Appendice A «Contabilità», e la specifica della Situazione
> (`contabilita-situazione-cantiere.md`, modello Excel «SintesiCommessa» di Alex).

**Scopo.** La direzione vede quanto costa davvero ogni cantiere, preso in automatico da ore, materiali, attrezzature e
SAL dei subappaltatori; registra cosa ha fatturato e incassato dal committente; e a fine trimestre fa la «situazione a
tutto il…» con ricavi, costi, spese generali e utile, bloccata e conservata nello storico. Il capocantiere prepara i
SAL dei subappaltatori e vede i SAL attivi del suo cantiere.

Pacchetto backend `contabilita/` (livello dominio). Non va confuso con `economia/`, che è la console di piattaforma
(quanto pagano le aziende clienti a noi).

## Dati del contratto (in comune alle quattro parti)
Committente, importo e costo da gara sono già nella scheda cantiere (`sites.client`, `amount`, `bid_cost`): si usano
quelli, senza copie. La migrazione di 1.17a aggiunge a `sites` (colonne facoltative): `overhead_pct` (spese generali %),
`profit_pct` (utile %), `payment_days` (giorni di pagamento dei SAL dei subappaltatori). Finestra «Dati del contratto»
nella Contabilità (azione Beta `kbud`).

## 1.17a Costi industriali
Tabella `site_costs` (costi inseriti a mano, RLS, sincronizzazione): `site_id`, `category` (`labour` manodopera della
ditta, `subcontract` subappalto e cottimo, `materials`, `equipment` attrezzature e noli, `other` altri costi diretti),
`description`, `amount`, `cost_date`, `wbs_task_id` (facoltativa, attività del Gantt come per i DDT).

Calcolo sul server, per cantiere e periodo (`GET /api/accounting/industrial-costs?siteId=&from=&to=`), una riga per
categoria con il dettaglio:
- **Manodopera della ditta** = ore effettive (del capocantiere se ci sono, altrimenti dell'operaio) × costo orario
  della persona; la cassa integrazione non ha costo.
- **Subappalto e cottimo** = ore × costo orario, **tranne** le ditte con almeno un SAL confermato: per quelle contano
  i SAL (1.17b), non le ore (§15.3 regola 1).
- **Materiali** = quantità caricate dai DDT confermati × prezzo (prezzo della bolla, altrimenti costo della scheda
  materiale), **esclusi** i DDT compresi in un SAL di fornitura e posa (§15.3 regola 2).
- **Attrezzature e noli** = noleggi (maturato: tariffa × giorni fino alla restituzione) e acquisti (prezzo alla data
  d'acquisto); i mezzi di proprietà ore × costo orario dalle ore attrezzature (1.16c, domanda C4); le ore dei noleggi non costano.
- **Altri costi diretti** e costi a mano delle altre categorie da `site_costs`.
- Avvisi: persone senza costo orario, materiali senza costo, attrezzature senza costo.
- Sotto il totale: **Spese generali (SG %)**, **Utile (U %)**, **Totale generale**. Nessun dato «da gara» (sezione
  gara futura, regola 11).

Schermata: periodo (mese con ‹ ›, oppure «dal…», «Togli la data di inizio»), filtro per categoria, tabella con totali,
«+ Aggiungi un costo», «Modifica», «Esporta in Excel», modello Excel dei costi a mano da scaricare e ricaricare
(azioni Beta `kcxtpl`, `kcxup`, con anteprima come l'importazione utenti 2.11).

## 1.17b Contabilità passiva: SAL dei subappaltatori
Tabella `subcontract_sals` (RLS, sincronizzazione): `site_id`, `company_name` (ditta dell'elenco Subappalto e cottimo
di Maestranze, oppure scritta a mano: Fornitori non c'è ancora), `number`, `sal_date`, `progressive_amount` (importo
progressivo a tutto il SAL), `amount` (importo di questo SAL: progressivo meno il precedente della stessa ditta,
proposto e modificabile; nei campi importo si possono scrivere operazioni, es. `12500+3200`), `retention` (ritenute),
`description`, `supply_and_install` (sì/no: fornitura e posa), `status` (`draft` / `confirmed`), `confirmed_by`,
`confirmed_at`, `paid_on` (pagato il), `log` (JSONB: chi ha creato, confermato, sbloccato, pagato e quando).
- `subcontract_sal_splits`: ripartizione dell'importo su più attività WBS (`wbs_task_id`, `amount`), con «Duplica»
  che propone la differenza ancora da ripartire (come i DDT).
- `subcontract_sal_delivery_notes`: per i SAL di fornitura e posa, i DDT compresi (non si contano più nei materiali) e
  le «voci di posa» con importo; «Ricalcola» rifà la somma.
- Allegati (modulo allegati): registro di contabilità, stato di avanzamento, fatture.
- **Lucchetto** (regola 8): «Confermo l'importo e blocco il SAL»; da confermato non si modifica finché non si sblocca.
  Solo i SAL confermati entrano nei costi industriali e nella WBS. «Segna pagato» / «Annulla il pagamento».
  Scadenza del pagamento = data del SAL + giorni di pagamento del cantiere.
- «Scarica la stampa del SAL» (PDF dalla stampa del browser).
Schermata: elenco per ditta con filtri (da confermare, confermati, da pagare, pagati), scheda del SAL con le azioni sopra.

## 1.17c Contabilità attiva
Tabella `active_documents` (RLS, sincronizzazione): `site_id`, `kind` (`sal`, `invoice` fattura, `economy_list` lista
in economia, `settlement` accordo bonario, `reserve` riserva), `number`, `doc_date`, `amount`, `vat_rate`,
`description`, `client` (dalla scheda cantiere, modificabile), `sal_id` (la lista in economia è collegata a un SAL
esistente e il suo importo si somma al SAL, regola 9), `due_date` (scadenza, anche come «… giorni» dalla data),
`collected` e `collected_on` (incassata il), `requested_amount` (riserva: importo richiesto), `settled_reserves`
(JSONB: le riserve chiuse dall'accordo bonario) e `settled_amount`. Allegati per ogni documento.
Schermata: elenco con filtri **Da incassare / Scadute / Incassate / Tutte**, «+ Nuovo SAL o fattura», «+ Nuova
riserva», «Modifica», «Segna incassata», «Esporta le riserve in Excel». Il capocantiere vede e prepara solo SAL e
liste in economia (domanda C2).

## 1.17d Situazione cantiere «a tutto il…»
Specifica completa in `contabilita-situazione-cantiere.md` (progetto di Alex); qui i dati.
Tabella `site_statements` (RLS, sincronizzazione): `site_id`, `as_of` (situazione a tutto il), `company_share_pct`
(quota impresa in ATI), `variations` (perizie e varianti), `advance` (anticipazione), `overhead_periods` (JSONB: % di
spese generali per periodo, es. anni precedenti 13 %, anno in corso 6,5 %), `bid_profit` (utile di gara, scritto a
mano), `status` (`draft` / `confirmed`, lucchetto), `confirmed_by`, `confirmed_at`, `snapshot` (JSONB scritto alla
conferma: tutti i numeri automatici di quel momento, così la situazione bloccata non cambia più), `item_ids` (JSONB: mappa voce → UUID, per gli allegati delle voci) e `log` (JSONB: registro degli eventi della situazione, chi e quando).
Tabella `site_statement_rows`: `statement_id`, `section` (`a2`, `a3`, `a4`, `a5`, `p1e1`, `p1e2`, `p2`, `p3`, `p4`),
`description`, `amount`, `supplier`, `invoice_number`, `invoice_date`, `cost_type`, `competence`, `estimate_state`
(`estimate` / `provisional` / `final`), per le stime `quantity_a` × `quantity_b` × `days` × `daily_rate`, `note`.
Allegati per riga e per voce, con codice automatico `<commessa>_a1a`, `<commessa>_P1`.
- Automatici fino alla data: **A1** SAL della contabilità attiva (più le liste in economia collegate), **A4** riserve e
  accordi bonari, **P1** costi industriali (1.17a); avanzamento % = lavori eseguiti / quota impresa.
- Rettifiche **p1e1** (costi da distribuire × % avanzamento) e **p1e2** (costi futuri × % avanzamento).
- Totali: TOT A, TOT P, C spese generali, D totale costi, E utile/perdita in € e %, margine industriale.
- Colonne **Contabile** e **Rettificata** affiancate. Colori: automatici in grigio, a mano normali, stime in evidenza
  (con testo, non solo colore).
- «🔒 Conferma e blocca» / «Sblocca»; **storico** delle situazioni con un piccolo grafico dell'utile %.
- «Esporta in Excel» con l'impianto del foglio «Sintesi» e PDF dalla stampa.

## Ruoli e permessi
Voci di menu: esistono `contabilita-costi`, `contabilita-attiva`, `contabilita-passiva`; si aggiunge
`contabilita-situazione` («Situazione cantiere»). Permesso nuovo **`accounting:approve`**: confermare e sbloccare
(lucchetto di SAL e situazioni), segnare pagamenti e incassi. Proposta (domanda C2):
| Ruolo | Costi industriali | Passiva (SAL sub) | Attiva | Situazione | `accounting:approve` |
|---|---|---|---|---|---|
| Proprietà, Manager | modifica | modifica | modifica | modifica | sì |
| Amministrativo | modifica | modifica | modifica | modifica | sì |
| Capocantiere | — | modifica (solo non confermati) | solo SAL e liste in economia | — | no |
| Caposquadra, Operaio | — | — | — | — | no |
Ambito per cantiere come per gli altri moduli (Manager e capocantiere solo sui cantieri assegnati, Proprietà su tutti).
Nuove versioni dei modelli di ruolo dove cambiano.

## Offline
Tabelle Dexie delle righe scritte a mano (`site_costs`, `subcontract_sals` e figlie, `active_documents`,
`site_statements`, con le righe dentro la situazione), nuova `version()`, in `DatiLocaliService.clear()`, scritture dalla outbox. I totali
calcolati (costi industriali, A1/P1 della situazione) arrivano dal server: offline si vede l'ultimo calcolo scaricato,
con la data. Conferma, sblocco, pagato e incassato si accodano come le altre scritture; un documento confermato
risponde 409 a una modifica arrivata dopo.

## Fuori scopo (per ora)
Sezione gara e confronto gara/reale (§11.3), fatture ricevute (regola 10: la passiva è solo SAL dei subappaltatori),
fatturazione elettronica e invio allo SdI, piano finanziario e piano pagamenti in Home (dopo, con la Dashboard numeri),
storico dei costi orari (oggi conta il costo orario attuale della persona), Fornitori e ordini APV (modulo Fornitori),
lettura IA dei documenti (1.17e).

## Note e dipendenze
Dipende da Cantieri (1.9), Gantt/WBS (1.10b), Maestranze e ore (1.12), Materiali e DDT (1.14), Attrezzature (1.16).
Il pacchetto `contabilita/` legge ore, DDT e attrezzature con query proprie (stesso livello dominio, nessuna
dipendenza Java verso gli altri moduli, ADR 0023). Dati economici riservati: 🔐 `/security-review` su ogni parte.
Il semaforo dei costi della scheda cantiere e la Dashboard useranno il totale dei costi industriali al posto di
`sites.costs_manual` quando c'è (domanda C11). Un ADR per le scelte nuove (lucchetto, snapshot, `accounting:approve`).

## Fatto quando
Per ogni parte: migrazione con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, permessi e ambito,
lucchetto → 409, regole contro il doppio conteggio), pagine con Dexie e outbox, esportazioni, schermate su PC e
telefono in tema chiaro e scuro, documentazione.

## Domande aperte per Alex, con la risposta proposta
**C1. Ordine delle quattro parti**: costi industriali, SAL dei subappaltatori, contabilità attiva, situazione
cantiere (la situazione usa le altre tre). → **Proposta: sì.**
**C2. Chi vede cosa**: la tabella sopra. Nella Beta l'Amministrativo non vede la Contabilità, ma la specifica della
Situazione e il lucchetto («Manager e Amministrazione») lo prevedono, e il suo modello di ruolo oggi la ha.
→ **Proposta: l'Amministrativo vede e modifica tutta la Contabilità e può confermare, sbloccare, segnare pagamenti e
incassi; il capocantiere solo i SAL dei subappaltatori (senza lucchetto né pagamenti) e SAL e liste in economia della
attiva, nei suoi cantieri; non vede costi industriali né situazione.**
**C3. Dati del contratto**: committente, importo e costo da gara restano quelli della scheda cantiere; la Contabilità
aggiunge solo spese generali %, utile % e giorni di pagamento, **per cantiere**. → **Proposta: sì.**
**C4. Mezzi di proprietà nei costi** finché non ci sono le ore attrezzature (1.16c): contano noleggi (maturato) e
acquisti; i mezzi di proprietà valgono zero con l'avviso «ore dei mezzi non ancora registrate». → **Proposta: sì**, e
la 1.16c si fa subito dopo la Contabilità. *Superata dalla 1.16c*: i mezzi di proprietà costano ore × costo orario;
resta un avviso per quelli con ore ma senza costo orario.
**C5. Costi a mano da Excel** (modello da scaricare e ricaricare, come nella Beta). → **Proposta: sì, nella 1.17a.**
**C6. Fornitura e posa** (DDT compresi nel SAL di un subappaltatore, che non contano più nei materiali).
→ **Proposta: sì, nella 1.17b.**
**C7. Ditta del SAL**: scelta dall'elenco Subappalto e cottimo di Maestranze o scritta a mano (Fornitori non c'è
ancora). → **Proposta: sì.**
**C8. Importo del SAL**: si scrive il progressivo e l'app calcola l'importo del SAL togliendo i precedenti della stessa
ditta (modificabile). → **Proposta: sì.**
**C9. Lettura IA** di SAL, fatture, registri di contabilità: è nella Beta, ma la si fa **dopo** le quattro parti
(1.17e), così prima si prova tutto a mano. → **Proposta: sì.**
**C10. Utile di gara nella Situazione**: campo scritto a mano finché non c'è la sezione gara. → **Proposta: sì.**
**C11. Semaforo e Dashboard**: usano i costi industriali calcolati al posto del «costo a mano» della scheda cantiere;
il valore a mano resta solo per i cantieri senza dati. → **Proposta: sì.**
**C12. Excel della Situazione**: un vero file Excel (.xlsx) con l'impianto del foglio «Sintesi», con una libreria
gratuita per uso commerciale (licenza MIT, da verificare); il PDF dalla stampa. → **Proposta: sì.**
